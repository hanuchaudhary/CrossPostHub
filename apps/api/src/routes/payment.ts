import { Hono } from "hono";
import { z } from "zod";

import {
  findPlan,
  getPlan,
  planForProduct,
  productIdForPlan,
} from "@repo/shared/pricing";

import { getDodo } from "../lib/dodo";
import { type AppEnv, dbFor, requireUser } from "./shared";

function transactionJson(transaction: Record<string, unknown>) {
  return { ...transaction, order_id: transaction.orderId };
}

const app = new Hono<AppEnv>();

app.get("", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const db = dbFor(c);
  const [transactions, subscriptions] = await Promise.all([
    db.transaction.findMany({
      where: { userId: user.id },
      include: { subscription: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.subscription.findMany({
      where: { userId: user.id, status: "active" },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  return c.json({
    transactions: transactions.map((item) =>
      transactionJson(item as unknown as Record<string, unknown>)
    ),
    subscriptions,
  });
});

app.post("", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const { order_id } = z
    .object({ order_id: z.string() })
    .parse(await c.req.json());
  const transaction = await dbFor(c).transaction.findFirst({
    where: {
      userId: user.id,
      OR: [{ id: order_id }, { orderId: order_id }, { paymentId: order_id }],
    },
  });
  return c.json({
    transaction: transaction
      ? transactionJson(transaction as unknown as Record<string, unknown>)
      : null,
  });
});

app.get("/subscription", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const db = dbFor(c);
  const active = await db.subscription.findFirst({
    where: { userId: user.id, status: "active" },
    orderBy: { updatedAt: "desc" },
  });
  const subscription =
    active ??
    (await db.subscription.findFirst({
      where: { userId: user.id, dodoSubscriptionId: { not: null } },
      orderBy: { updatedAt: "desc" },
    }));
  return subscription
    ? c.json({ status: subscription.status, subscription })
    : c.json({ status: "none" });
});

app.get("/usage", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const db = dbFor(c);
  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const resetsAt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  const [active, posts, scheduled] = await Promise.all([
    db.subscription.findFirst({
      where: { userId: user.id, status: "active" },
      orderBy: { updatedAt: "desc" },
    }),
    db.post.count({
      where: {
        userId: user.id,
        status: { not: "DRAFT" },
        createdAt: { gte: periodStart, lt: resetsAt },
      },
    }),
    db.post.count({
      where: {
        userId: user.id,
        status: { not: "DRAFT" },
        isScheduled: true,
        createdAt: { gte: periodStart, lt: resetsAt },
      },
    }),
  ]);
  const plan = getPlan(active?.planId);
  return c.json({
    planId: plan.id,
    periodStart: periodStart.toISOString(),
    resetsAt: resetsAt.toISOString(),
    posts: { used: posts, limit: plan.limits.posts },
    scheduled: { used: scheduled, limit: plan.limits.scheduled },
  });
});

app.post("/subscribe", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const { planId } = z
    .object({ planId: z.string().min(1) })
    .parse(await c.req.json());
  const db = dbFor(c);
  const plan = findPlan(planId) ?? planForProduct(planId, c.env);
  if (!plan) return c.json({ error: "Invalid plan" }, 400);
  const existing = await db.subscription.findFirst({
    where: {
      userId: user.id,
      dodoSubscriptionId: { not: null },
      status: { in: ["active", "on_hold", "pending"] },
    },
  });
  if (existing)
    return c.json(
      { error: "Manage your existing subscription in the billing portal." },
      409
    );
  if (plan.price === 0) {
    const subscription = await db.subscription.create({
      data: { userId: user.id, planId: plan.id, status: "active" },
    });
    return c.json({
      message: "Free plan activated",
      subscriptionId: subscription.id,
      checkout_url: `${c.env.CLIENT_URL}/dashboard`,
    });
  }
  const productId = productIdForPlan(plan.id, c.env);
  if (!productId)
    return c.json(
      { error: "This plan is not configured in Dodo Payments" },
      400
    );
  const dbUser = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  const checkout = await getDodo(c.env).checkoutSessions.create({
    product_cart: [{ product_id: productId, quantity: 1 }],
    customer: dbUser.dodoCustomerId
      ? { customer_id: dbUser.dodoCustomerId }
      : { email: dbUser.email, name: dbUser.name },
    metadata: {
      better_auth_user_id: user.id,
      plan_id: plan.id,
      reference_id: crypto.randomUUID(),
    },
    return_url: `${c.env.CLIENT_URL}/billing`,
  });
  return c.json({
    checkout_url: checkout.checkout_url,
    checkout_id: checkout.session_id,
  });
});

export default app;
