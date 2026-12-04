import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, dbFor } from "../shared";
import {
  matchingUser,
  owner,
  PAGE_SIZE,
  pageQuery,
  searchQuery,
} from "./shared";

const app = new Hono<AppEnv>();

const window = (page: number) => ({
  skip: (page - 1) * PAGE_SIZE,
  take: PAGE_SIZE,
});

app.get("/transactions", async (c) => {
  const { status, search, page } = z
    .object({
      status: z
        .enum([
          "SUCCESS",
          "FAILED",
          "PENDING",
          "REFUNDED",
          "CANCELLED",
          "PAUSED",
        ])
        .optional(),
      search: searchQuery,
      page: pageQuery,
    })
    .parse(c.req.query());
  const where = {
    ...(status ? { status } : {}),
    ...(search ? { user: matchingUser(search) } : {}),
  };
  const db = dbFor(c);
  const [rows, total] = await Promise.all([
    db.transaction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...window(page),
      select: {
        id: true,
        paymentId: true,
        amount: true,
        refundedAmount: true,
        currency: true,
        status: true,
        failureReason: true,
        createdAt: true,
        user: owner,
      },
    }),
    db.transaction.count({ where }),
  ]);
  return c.json({ total, pageSize: PAGE_SIZE, rows });
});

app.get("/subscriptions", async (c) => {
  const { status, source, search, page } = z
    .object({
      status: z
        .enum([
          "active",
          "on_hold",
          "pending",
          "cancelled",
          "failed",
          "expired",
        ])
        .optional(),
      source: z.enum(["dodo", "given"]).optional(),
      search: searchQuery,
      page: pageQuery,
    })
    .parse(c.req.query());
  const where = {
    planId: { in: ["pro", "premium"] },
    ...(status ? { status } : {}),
    ...(source
      ? { dodoSubscriptionId: source === "dodo" ? { not: null } : null }
      : {}),
    ...(search ? { user: matchingUser(search) } : {}),
  };
  const db = dbFor(c);
  const [rows, total] = await Promise.all([
    db.subscription.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      ...window(page),
      include: { user: owner },
    }),
    db.subscription.count({ where }),
  ]);
  return c.json({
    total,
    pageSize: PAGE_SIZE,
    rows: rows.map((row) => ({
      id: row.id,
      planId: row.planId,
      status: row.status,
      given: row.dodoSubscriptionId === null,
      nextBillingAt: row.nextBillingAt,
      createdAt: row.createdAt,
      user: row.user,
    })),
  });
});

app.get("/webhooks", async (c) => {
  const page = pageQuery.parse(c.req.query("page"));
  const db = dbFor(c);
  const [rows, total] = await Promise.all([
    db.webhookEvent.findMany({
      orderBy: { createdAt: "desc" },
      ...window(page),
    }),
    db.webhookEvent.count(),
  ]);
  return c.json({ total, pageSize: PAGE_SIZE, rows });
});

export default app;
