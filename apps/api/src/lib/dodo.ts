import { planForProduct } from "@repo/shared/pricing";
import DodoPayments from "dodopayments";
import type {
  Payment,
  Refund,
  Subscription,
  WebhookPayload,
} from "@dodopayments/core";
import type { PrismaClient } from "../../generated/prisma/client";
import type { Bindings } from "../types";

export function getDodo(env: Bindings) {
  return new DodoPayments({
    bearerToken: env.DODO_PAYMENTS_API_KEY,
    environment:
      env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode",
    webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY,
  });
}

function statusForPayment(type: WebhookPayload["type"]) {
  if (type === "payment.succeeded") return "SUCCESS" as const;
  if (type === "payment.failed") return "FAILED" as const;
  if (type === "payment.cancelled") return "CANCELLED" as const;
  return "PENDING" as const;
}

function eventId(payload: WebhookPayload) {
  const data = payload.data as unknown as Record<string, string | undefined>;
  const subject =
    data.refund_id ?? data.payment_id ?? data.subscription_id ?? "";
  return `${payload.type}:${new Date(payload.timestamp).getTime()}:${subject}`;
}

export async function syncDodoWebhook(
  db: PrismaClient,
  payload: WebhookPayload,
  env: Bindings,
) {
  const id = eventId(payload);
  const seen =
    payload.type === "refund.succeeded" &&
    (await db.webhookEvent.findUnique({ where: { id } }));
  if (!seen) await applyDodoWebhook(db, payload, env);
  await db.webhookEvent.upsert({
    where: { id },
    create: { id, type: payload.type },
    update: {},
  });
}

async function applyRefund(db: PrismaClient, data: Refund) {
  const transaction = await db.transaction.findUnique({
    where: { paymentId: data.payment_id },
    select: { amount: true, refundedAmount: true },
  });
  if (!transaction) return;
  const total = transaction.amount ?? 0;
  const refunded = data.is_partial
    ? Math.min(total, (transaction.refundedAmount ?? 0) + (data.amount ?? 0))
    : total;
  await db.transaction.update({
    where: { paymentId: data.payment_id },
    data: {
      refundedAmount: refunded,
      ...(refunded >= total ? { status: "REFUNDED" as const } : {}),
    },
  });
}

async function applyDodoWebhook(
  db: PrismaClient,
  payload: WebhookPayload,
  env: Bindings,
) {
  if (payload.type === "refund.succeeded") {
    await applyRefund(db, payload.data as Refund);
    return;
  }

  if (payload.type.startsWith("payment.")) {
    const data = payload.data as Payment;
    const user = await db.user.findUnique({
      where: { dodoCustomerId: data.customer.customer_id },
    });
    if (!user) return;
    const dodoSubscriptionId = data.subscription_id ?? undefined;
    const subscription = dodoSubscriptionId
      ? await db.subscription.findUnique({ where: { dodoSubscriptionId } })
      : null;
    await db.transaction.upsert({
      where: { paymentId: data.payment_id },
      create: {
        userId: user.id,
        subscriptionId: subscription?.id,
        orderId: String(data.metadata?.reference_id ?? data.payment_id),
        paymentId: data.payment_id,
        amount: data.total_amount,
        currency: data.currency,
        status: statusForPayment(payload.type),
        captured: payload.type === "payment.succeeded",
        failureReason: data.error_message ?? null,
      },
      update: {
        failureReason: data.error_message ?? null,
        status: statusForPayment(payload.type),
        captured: payload.type === "payment.succeeded",
        subscriptionId: subscription?.id,
      },
    });
    return;
  }

  if (payload.type.startsWith("subscription.")) {
    const data = payload.data as Subscription;
    const user = await db.user.findUnique({
      where: { dodoCustomerId: data.customer.customer_id },
    });
    const plan = planForProduct(data.product_id, env);
    if (!user || !plan) return;
    await db.subscription.upsert({
      where: { dodoSubscriptionId: data.subscription_id },
      create: {
        userId: user.id,
        planId: plan.id,
        dodoSubscriptionId: data.subscription_id,
        status: data.status,
        nextBillingAt: data.next_billing_date
          ? new Date(data.next_billing_date)
          : null,
      },
      update: {
        planId: plan.id,
        status: data.status,
        nextBillingAt: data.next_billing_date
          ? new Date(data.next_billing_date)
          : null,
      },
    });
  }
}
