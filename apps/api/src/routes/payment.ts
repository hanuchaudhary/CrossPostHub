import { Hono } from "hono";
import { z } from "zod";

import {
  ADMIN_PLAN,
  findPlan,
  planForProduct,
  productIdForPlan,
} from "@repo/shared/pricing";

import { getDodo } from "../lib/dodo";
import { isAdmin, usageFor } from "../lib/plan";
import { type AppEnv, dbFor, requireUser } from "./shared";

const app = new Hono<AppEnv>();

app.get("/subscription", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const db = dbFor(c);
  if (await isAdmin(db, user.id))
    return c.json({
      status: "active",
      subscription: { planId: ADMIN_PLAN.id },
    });
  const select = {
    status: true,
    planId: true,
    nextBillingAt: true,
    dodoSubscriptionId: true,
  };
  const active = await db.subscription.findFirst({
    where: { userId: user.id, status: "active" },
    orderBy: { updatedAt: "desc" },
    select,
  });
  const subscription =
    active ??
    (await db.subscription.findFirst({
      where: { userId: user.id, dodoSubscriptionId: { not: null } },
      orderBy: { updatedAt: "desc" },
      select,
    }));
  if (!subscription) return c.json({ status: "none" });
  const { status, ...details } = subscription;
  return c.json({ status, subscription: details });
});

app.get("/usage", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  return c.json(await usageFor(dbFor(c), user.id));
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
    await db.subscription.create({
      data: { userId: user.id, planId: plan.id, status: "active" },
    });
    return c.json({ checkout_url: `${c.env.CLIENT_URL}/dashboard` });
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
  return c.json({ checkout_url: checkout.checkout_url });
});

export default app;
