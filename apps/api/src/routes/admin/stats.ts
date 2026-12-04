import { Hono } from "hono";
import { z } from "zod";

import { getPlan } from "@repo/shared/pricing";

import { type AppEnv, dbFor } from "../shared";

const app = new Hono<AppEnv>();

const RANGES = { day: 30, week: 12, month: 12 } as const;

export function bucketStarts(range: keyof typeof RANGES, now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const monday = now.getUTCDate() - ((now.getUTCDay() + 6) % 7);
  return Array.from({ length: RANGES[range] }, (_, index) => {
    const back = RANGES[range] - 1 - index;
    if (range === "month") return new Date(Date.UTC(year, month - back, 1));
    if (range === "week")
      return new Date(Date.UTC(year, month, monday - back * 7));
    return new Date(Date.UTC(year, month, now.getUTCDate() - back));
  });
}

function series(starts: Date[], rows: { createdAt: Date }[]) {
  const values = starts.map(() => 0);
  for (const { createdAt } of rows) {
    const time = new Date(createdAt).getTime();
    const index = starts.findLastIndex((start) => start.getTime() <= time);
    if (index >= 0) values[index]!++;
  }
  return starts.map((start, index) => ({
    start: start.toISOString(),
    value: values[index]!,
  }));
}

app.get("/", async (c) => {
  const range = z
    .enum(["day", "week", "month"])
    .default("day")
    .parse(c.req.query("range"));
  const starts = bucketStarts(range);
  const since = { gte: starts[0]! };
  const db = dbFor(c);
  const [users, posts, platforms, paying, money] = await Promise.all([
    db.user.findMany({
      where: { createdAt: since },
      select: { createdAt: true },
    }),
    db.post.findMany({
      where: { createdAt: since, status: { not: "DRAFT" } },
      select: { createdAt: true },
    }),
    db.post.groupBy({
      by: ["provider", "status"],
      where: { status: { not: "DRAFT" } },
      _count: { _all: true },
    }),
    db.subscription.findMany({
      where: {
        status: "active",
        dodoSubscriptionId: { not: null },
        planId: { in: ["pro", "premium"] },
      },
      select: { userId: true, planId: true },
    }),
    db.transaction.groupBy({
      by: ["currency"],
      where: { status: { in: ["SUCCESS", "REFUNDED"] } },
      _sum: { amount: true, refundedAmount: true },
    }),
  ]);
  const byPlatform = new Map<
    string,
    { success: number; failed: number; pending: number }
  >();
  for (const row of platforms) {
    if (!row.provider) continue;
    const counts = byPlatform.get(row.provider) ?? {
      success: 0,
      failed: 0,
      pending: 0,
    };
    counts[row.status.toLowerCase() as keyof typeof counts] += row._count._all;
    byPlatform.set(row.provider, counts);
  }
  const payers = (planId: string) =>
    new Set(
      paying.filter((row) => row.planId === planId).map((row) => row.userId)
    ).size;
  return c.json({
    signups: series(starts, users),
    posts: series(starts, posts),
    platforms: [...byPlatform]
      .map(([provider, counts]) => ({ provider, ...counts }))
      .sort(
        (a, b) =>
          b.success + b.failed + b.pending - (a.success + a.failed + a.pending)
      ),
    revenue: {
      mrr: paying.reduce((sum, row) => sum + getPlan(row.planId).price, 0),
      paid: { pro: payers("pro"), premium: payers("premium") },
      collected: money.map((row) => ({
        currency: row.currency ?? "USD",
        amount: row._sum.amount ?? 0,
        refunded: row._sum.refundedAmount ?? 0,
      })),
    },
  });
});

export default app;
