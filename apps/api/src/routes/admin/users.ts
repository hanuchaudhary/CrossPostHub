import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

import { ADMIN_PLAN } from "@repo/shared/pricing";

import { usageFor } from "../../lib/plan";
import { PostService } from "../../modules/post/service";
import { type AppContext, type AppEnv, dbFor, requireUser } from "../shared";
import { matchingUser, PAGE_SIZE, pageQuery, searchQuery } from "./shared";

const PAID_PLANS = ["pro", "premium"];

const app = new Hono<AppEnv>();

const summary = {
  id: true,
  name: true,
  email: true,
  image: true,
  role: true,
  banned: true,
  createdAt: true,
} as const;

const activePlan = {
  where: { status: "active" },
  orderBy: { updatedAt: "desc" },
  take: 1,
  select: { planId: true },
} as const;

const billedByDodo = (userId: string) => ({
  userId,
  dodoSubscriptionId: { not: null },
  status: { in: ["active", "on_hold", "pending"] },
});

app.get("/", async (c) => {
  const { search, plan, role, joined, page } = z
    .object({
      search: searchQuery,
      plan: z.enum(["free", "pro", "premium"]).optional(),
      role: z.enum(["USER", "ADMIN"]).optional(),
      joined: z.coerce.number().int().positive().max(3650).optional(),
      page: pageQuery,
    })
    .parse(c.req.query());
  const where = {
    ...(search ? matchingUser(search) : {}),
    ...(role ? { role } : {}),
    ...(joined
      ? { createdAt: { gte: new Date(Date.now() - joined * 86_400_000) } }
      : {}),
    ...(plan === "free"
      ? {
          subscriptions: {
            none: { status: "active", planId: { in: PAID_PLANS } },
          },
        }
      : plan
        ? { subscriptions: { some: { status: "active", planId: plan } } }
        : {}),
    ...(plan ? { NOT: { role: "ADMIN" as const } } : {}),
  };
  const db = dbFor(c);
  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        ...summary,
        subscriptions: activePlan,
        socialConnections: { select: { provider: true } },
        _count: { select: { posts: { where: { status: { not: "DRAFT" } } } } },
      },
    }),
    db.user.count({ where }),
  ]);
  return c.json({
    total,
    pageSize: PAGE_SIZE,
    users: rows.map(
      ({ subscriptions, socialConnections, _count, ...user }) => ({
        ...user,
        planId:
          user.role === "ADMIN"
            ? ADMIN_PLAN.id
            : (subscriptions[0]?.planId ?? "free"),
        providers: [...new Set(socialConnections.map((row) => row.provider))],
        posts: _count.posts,
      })
    ),
  });
});

const findUser = (c: AppContext, id: string) =>
  dbFor(c).user.findUnique({
    where: { id },
    select: {
      ...summary,
      emailVerified: true,
      bonusPosts: true,
      bonusScheduled: true,
    },
  });

const existing = createMiddleware<AppEnv>(async (c, next) => {
  if (!(await findUser(c, c.req.param("id")!)))
    return c.json({ error: "User not found" }, 404);
  await next();
});

const notSelf = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.param("id") === requireUser(c)!.id)
    return c.json({ error: "You can't do this to your own account" }, 400);
  await next();
});

app.get("/:id", async (c) => {
  const id = c.req.param("id");
  const user = await findUser(c, id);
  if (!user) return c.json({ error: "User not found" }, 404);
  const db = dbFor(c);
  const [usage, billed, connections, posts, transactions] = await Promise.all([
    usageFor(db, id),
    db.subscription.findFirst({ where: billedByDodo(id) }),
    db.socialConnection.findMany({
      where: { userId: id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        provider: true,
        name: true,
        avatarUrl: true,
        status: true,
      },
    }),
    db.post.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        text: true,
        provider: true,
        status: true,
        scheduledFor: true,
        createdAt: true,
      },
    }),
    db.transaction.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        amount: true,
        currency: true,
        status: true,
        createdAt: true,
      },
    }),
  ]);
  return c.json({
    user,
    self: id === requireUser(c)!.id,
    paysThroughDodo: Boolean(billed),
    usage,
    connections,
    posts,
    transactions,
  });
});

app.patch("/:id/role", existing, notSelf, async (c) => {
  const { role } = z
    .object({ role: z.enum(["USER", "ADMIN"]) })
    .parse(await c.req.json());
  await dbFor(c).user.update({
    where: { id: c.req.param("id") },
    data: { role },
  });
  return c.json({ success: true });
});

app.post("/:id/verify-email", existing, async (c) => {
  await dbFor(c).user.update({
    where: { id: c.req.param("id") },
    data: { emailVerified: true },
  });
  return c.json({ success: true });
});

app.put("/:id/plan", existing, async (c) => {
  const { planId } = z
    .object({ planId: z.enum(["pro", "premium"]).nullable() })
    .parse(await c.req.json());
  const userId = c.req.param("id")!;
  const db = dbFor(c);
  if (await db.subscription.findFirst({ where: billedByDodo(userId) }))
    return c.json(
      { error: "This user pays through Dodo. Change the plan there." },
      409
    );
  await db.subscription.updateMany({
    where: { userId, dodoSubscriptionId: null, status: "active" },
    data: { status: "cancelled" },
  });
  if (planId)
    await db.subscription.create({
      data: { userId, planId, status: "active" },
    });
  return c.json({ success: true });
});

app.put("/:id/quota", existing, async (c) => {
  const extra = z.number().int().min(0).max(100_000);
  const data = z
    .object({ bonusPosts: extra, bonusScheduled: extra })
    .parse(await c.req.json());
  await dbFor(c).user.update({ where: { id: c.req.param("id") }, data });
  return c.json({ success: true });
});

app.post("/:id/reset-usage", existing, async (c) => {
  await dbFor(c).user.update({
    where: { id: c.req.param("id") },
    data: { usageResetAt: new Date() },
  });
  return c.json({ success: true });
});

app.post("/:id/ban", existing, notSelf, async (c) => {
  const userId = c.req.param("id")!;
  const db = dbFor(c);
  await db.user.update({ where: { id: userId }, data: { banned: true } });
  await db.session.deleteMany({ where: { userId } });
  return c.json({ success: true });
});

app.post("/:id/unban", existing, async (c) => {
  await dbFor(c).user.update({
    where: { id: c.req.param("id") },
    data: { banned: false, banReason: null, banExpires: null },
  });
  return c.json({ success: true });
});

app.post("/:id/logout", existing, notSelf, async (c) => {
  await dbFor(c).session.deleteMany({ where: { userId: c.req.param("id") } });
  return c.json({ success: true });
});

app.delete("/:id", existing, notSelf, async (c) => {
  const userId = c.req.param("id")!;
  const db = dbFor(c);
  if (await db.subscription.findFirst({ where: billedByDodo(userId) }))
    return c.json(
      { error: "Cancel this user's Dodo subscription first." },
      409
    );
  await db.session.deleteMany({ where: { userId } });
  const connections = await db.socialConnection.findMany({
    where: { userId },
    select: { id: true },
  });
  for (const { id } of connections)
    await PostService.disconnect(db, c.env, userId, id);
  let cursor: string | undefined;
  do {
    const page = await c.env.MEDIA_BUCKET.list({
      prefix: `media/${userId}/`,
      cursor,
    });
    if (page.objects.length)
      await c.env.MEDIA_BUCKET.delete(page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await db.socialConnectState.deleteMany({ where: { userId } });
  await db.user.delete({ where: { id: userId } });
  return c.json({ success: true });
});

export default app;
