import { expect, test } from "bun:test";
import { getDodo, syncDodoWebhook } from "../../../apps/api/src/lib/dodo";
import { asPrisma, bindings, database, isolate } from "../support";
isolate();
type Payload = Parameters<typeof syncDodoWebhook>[1];

test("Dodo client selects the configured environment without making requests", () => {
  const { env } = bindings();
  expect(getDodo(env).baseURL).toContain("test");
  env.DODO_PAYMENTS_ENVIRONMENT = "live_mode";
  expect(getDodo(env).baseURL).not.toContain("test");
});

for (const [type, status] of [
  ["payment.succeeded", "SUCCESS"],
  ["payment.failed", "FAILED"],
  ["payment.cancelled", "CANCELLED"],
  ["payment.processing", "PENDING"],
]) {
  test(`webhook sync maps ${type} to ${status} and upserts by payment ID`, async () => {
    const db = database();
    db.user.findUnique.mockResolvedValue({ id: "user-1" });
    db.subscription.findUnique.mockResolvedValue({ id: "local-sub" });
    db.transaction.upsert.mockResolvedValue({});
    const payload = {
      business_id: "business-test",
      timestamp: new Date("2026-01-01T00:00:00Z"),
      type,
      data: {
        payment_id: "payment-1",
        subscription_id: "dodo-sub",
        customer: { customer_id: "customer-1" },
        total_amount: 1500,
        currency: "USD",
        metadata: { reference_id: "reference-1" },
      },
    } as Payload;
    await syncDodoWebhook(asPrisma(db), payload, bindings().env);
    const input = db.transaction.upsert.mock.calls[0]![0];
    expect(input.where).toEqual({ paymentId: "payment-1" });
    expect(input.create).toMatchObject({
      userId: "user-1",
      subscriptionId: "local-sub",
      orderId: "reference-1",
      amount: 1500,
      currency: "USD",
      status,
      captured: type === "payment.succeeded",
    });
    expect(input.update).toEqual({
      status,
      captured: type === "payment.succeeded",
      subscriptionId: "local-sub",
      failureReason: null,
    });
  });
}

test("webhook sync ignores unknown customers and falls back to payment IDs", async () => {
  const db = database();
  const payload = {
    business_id: "business-test",
    timestamp: new Date("2026-01-01T00:00:00Z"),
    type: "payment.succeeded",
    data: {
      payment_id: "payment-1",
      customer: { customer_id: "unknown" },
      total_amount: 0,
      currency: "USD",
    },
  } as Payload;
  db.user.findUnique
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ id: "user-1" });
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(db.transaction.upsert).not.toHaveBeenCalled();
  db.transaction.upsert.mockResolvedValue({});
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(db.transaction.upsert.mock.calls[0]![0].create.orderId).toBe(
    "payment-1",
  );
  expect(db.subscription.findUnique).not.toHaveBeenCalled();
});

for (const status of ["active", "on_hold", "cancelled"]) {
  test(`webhook sync updates ${status} subscription lifecycle`, async () => {
    const db = database();
    db.user.findUnique.mockResolvedValue({ id: "user-1" });
    db.subscription.upsert.mockResolvedValue({});
    const payload = {
      business_id: "business-test",
      timestamp: new Date("2026-01-01T00:00:00Z"),
      type: `subscription.${status}`,
      data: {
        subscription_id: "dodo-sub",
        product_id: "product-pro",
        customer: { customer_id: "customer-1" },
        status,
        next_billing_date: "2026-12-01T00:00:00Z",
      },
    } as Payload;
    await syncDodoWebhook(asPrisma(db), payload, bindings().env);
    expect(db.subscription.upsert.mock.calls[0]![0]).toEqual({
      where: { dodoSubscriptionId: "dodo-sub" },
      create: {
        userId: "user-1",
        planId: "pro",
        dodoSubscriptionId: "dodo-sub",
        status,
        nextBillingAt: new Date("2026-12-01T00:00:00Z"),
      },
      update: {
        planId: "pro",
        status,
        nextBillingAt: new Date("2026-12-01T00:00:00Z"),
      },
    });
  });
}

test("webhook sync skips unmapped subscriptions and clears missing billing dates", async () => {
  const db = database();
  const payload = {
    business_id: "business-test",
    timestamp: new Date("2026-01-01T00:00:00Z"),
    type: "subscription.active",
    data: {
      subscription_id: "sub-1",
      product_id: "product-1",
      customer: { customer_id: "customer-1" },
      status: "active",
    },
  } as Payload;
  db.user.findUnique.mockResolvedValue({ id: "user-1" });
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(db.subscription.upsert).not.toHaveBeenCalled();
  db.subscription.upsert.mockResolvedValue({});
  payload.data = { ...payload.data, product_id: "product-pro" } as typeof payload.data;
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(
    db.subscription.upsert.mock.calls[0]![0].update.nextBillingAt,
  ).toBeNull();
});

test("webhook sync ignores unrelated events", async () => {
  const db = database();
  await syncDodoWebhook(asPrisma(db), {
    type: "dispute.opened",
    data: {},
  } as Payload, bindings().env);
  expect(db.user.findUnique).not.toHaveBeenCalled();
  expect(db.transaction.upsert).not.toHaveBeenCalled();
});

const refund = (data: Record<string, unknown>) =>
  ({
    business_id: "business-test",
    timestamp: new Date("2026-01-02T00:00:00Z"),
    type: "refund.succeeded",
    data: { refund_id: "refund-1", payment_id: "payment-1", ...data },
  }) as unknown as Payload;

test("a full refund marks the payment refunded and logs the webhook", async () => {
  const db = database();
  db.transaction.findUnique.mockResolvedValue({
    amount: 1000,
    refundedAmount: null,
  });
  db.transaction.update.mockResolvedValue({});
  await syncDodoWebhook(
    asPrisma(db),
    refund({ is_partial: false }),
    bindings().env,
  );
  expect(db.transaction.update.mock.calls[0]![0].data).toEqual({
    refundedAmount: 1000,
    status: "REFUNDED",
  });
  expect(db.webhookEvent.upsert.mock.calls[0]![0].create.type).toBe(
    "refund.succeeded",
  );
});

test("a partial refund keeps the payment and is counted once", async () => {
  const db = database();
  db.transaction.findUnique.mockResolvedValue({
    amount: 1000,
    refundedAmount: 100,
  });
  db.transaction.update.mockResolvedValue({});
  const payload = refund({ is_partial: true, amount: 250 });
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(db.transaction.update.mock.calls[0]![0].data).toEqual({
    refundedAmount: 350,
  });
  db.webhookEvent.findUnique.mockResolvedValue({ id: "seen" });
  await syncDodoWebhook(asPrisma(db), payload, bindings().env);
  expect(db.transaction.update).toHaveBeenCalledTimes(1);
});
