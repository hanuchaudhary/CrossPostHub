import { ADMIN_PLAN, getPlan } from "@repo/shared/pricing";

import type { PrismaClient } from "../../generated/prisma/client";

export async function isAdmin(db: PrismaClient, userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  return user?.role === "ADMIN";
}

export async function effectivePlan(db: PrismaClient, userId: string) {
  if (await isAdmin(db, userId)) return ADMIN_PLAN;
  const active = await db.subscription.findFirst({
    where: { userId, status: "active" },
    orderBy: { updatedAt: "desc" },
  });
  return getPlan(active?.planId);
}

export async function usageFor(db: PrismaClient, userId: string) {
  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const resetsAt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  const [plan, user] = await Promise.all([
    effectivePlan(db, userId),
    db.user.findUnique({
      where: { id: userId },
      select: { bonusPosts: true, bonusScheduled: true, usageResetAt: true },
    }),
  ]);
  const since =
    user?.usageResetAt && user.usageResetAt > periodStart
      ? user.usageResetAt
      : periodStart;
  const where = {
    userId,
    status: { not: "DRAFT" as const },
    createdAt: { gte: since, lt: resetsAt },
  };
  const [posts, scheduled] = await Promise.all([
    db.post.count({ where }),
    db.post.count({ where: { ...where, isScheduled: true } }),
  ]);
  const extended = (limit: number | null, bonus = 0) =>
    limit === null ? null : limit + bonus;
  return {
    planId: plan.id,
    periodStart,
    resetsAt,
    posts: {
      used: posts,
      limit: extended(plan.limits.posts, user?.bonusPosts),
    },
    scheduled: {
      used: scheduled,
      limit: extended(plan.limits.scheduled, user?.bonusScheduled),
    },
  };
}
