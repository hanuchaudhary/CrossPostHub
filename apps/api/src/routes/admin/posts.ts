import { Hono } from "hono";
import { z } from "zod";

import { PLATFORMS } from "@repo/shared/platforms";

import { turnedOff } from "../../lib/platforms";
import { requeuePost } from "../../lib/requeue-post";
import { type AppEnv, dbFor } from "../shared";
import {
  matchingUser,
  owner,
  PAGE_SIZE,
  pageQuery,
  searchQuery,
} from "./shared";

const STUCK_AFTER_MS = 10 * 60_000;

const app = new Hono<AppEnv>();

const stuckWhere = () => {
  const before = new Date(Date.now() - STUCK_AFTER_MS);
  return {
    status: "PENDING" as const,
    OR: [
      { scheduledFor: { lt: before } },
      { scheduledFor: null, updatedAt: { lt: before } },
    ],
  };
};

const upcomingWhere = () => ({
  status: "PENDING" as const,
  isScheduled: true,
  scheduledFor: { gt: new Date(Date.now() + 60_000) },
});

const statusWhere = {
  scheduled: upcomingWhere,
  pending: () => ({ status: "PENDING" as const }),
  success: () => ({ status: "SUCCESS" as const }),
  failed: () => ({ status: "FAILED" as const }),
  draft: () => ({ status: "DRAFT" as const }),
  stuck: stuckWhere,
};

const isStuck = (post: {
  status: string;
  scheduledFor: Date | null;
  updatedAt: Date;
}) =>
  post.status === "PENDING" &&
  new Date(post.scheduledFor ?? post.updatedAt).getTime() <
    Date.now() - STUCK_AFTER_MS;

app.get("/", async (c) => {
  const { status, platform, search, page } = z
    .object({
      status: z
        .enum([
          "scheduled",
          "pending",
          "success",
          "failed",
          "draft",
          "stuck",
        ])
        .optional(),
      platform: z.enum(PLATFORMS).optional(),
      search: searchQuery,
      page: pageQuery,
    })
    .parse(c.req.query());
  const where = {
    ...(status ? statusWhere[status]() : {}),
    ...(platform ? { provider: platform } : {}),
    ...(search ? { user: matchingUser(search) } : {}),
  };
  const db = dbFor(c);
  const [rows, total, stuck] = await Promise.all([
    db.post.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { user: owner },
    }),
    db.post.count({ where }),
    db.post.count({ where: stuckWhere() }),
  ]);
  return c.json({
    total,
    stuck,
    pageSize: PAGE_SIZE,
    posts: rows.map((post) => ({
      id: post.id,
      text: post.text,
      provider: post.provider,
      status: post.status,
      isScheduled: post.isScheduled,
      scheduledFor: post.scheduledFor,
      createdAt: post.createdAt,
      error: post.error,
      mediaCount: ((post.mediaKeys as string[] | null) ?? []).length,
      stuck: isStuck(post),
      upcoming:
        post.status === "PENDING" &&
        post.isScheduled &&
        !!post.scheduledFor &&
        new Date(post.scheduledFor).getTime() > Date.now() + 60_000,
      user: post.user,
    })),
  });
});

app.post("/:id/retry", async (c) => {
  const db = dbFor(c);
  const post = await db.post.findUnique({ where: { id: c.req.param("id") } });
  if (!post) return c.json({ error: "Post not found" }, 404);
  const provider = PLATFORMS.find((id) => id === post.provider);
  const refused = { error: "Only failed or stuck posts can be retried" };
  if (!provider || (post.status !== "FAILED" && !isStuck(post)))
    return c.json(refused, 409);
  const off = await turnedOff(db, [provider]);
  if (off) return c.json({ error: off }, 409);
  if (!(await requeuePost(db, c.env, post, provider)))
    return c.json(refused, 409);
  return c.json({ success: true });
});

app.post("/:id/cancel", async (c) => {
  const { count } = await dbFor(c).post.deleteMany({
    where: { id: c.req.param("id"), ...upcomingWhere() },
  });
  if (!count)
    return c.json({ error: "Only upcoming scheduled posts can be cancelled" }, 409);
  return c.json({ success: true });
});

app.delete("/:id", async (c) => {
  const db = dbFor(c);
  const post = await db.post.findUnique({ where: { id: c.req.param("id") } });
  if (!post) return c.json({ error: "Post not found" }, 404);
  await db.post.delete({ where: { id: post.id } });
  const others = await db.post.findMany({
    where: { userId: post.userId },
    select: { mediaKeys: true },
  });
  const used = new Set(
    others.flatMap((other) => (other.mediaKeys as string[] | null) ?? [])
  );
  const unused = ((post.mediaKeys as string[] | null) ?? []).filter(
    (key) => key.startsWith(`media/${post.userId}/`) && !used.has(key)
  );
  if (unused.length) await c.env.MEDIA_BUCKET.delete(unused);
  return c.json({ success: true });
});

export default app;
