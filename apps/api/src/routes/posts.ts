import { type Context, Hono } from "hono";
import { z } from "zod";

import {
  contentProblem,
  MAX_SCHEDULE_DAYS,
  type Platform,
  PLATFORMS,
} from "@repo/shared/platforms";
import { exceedsPostLimits, getPlan } from "@repo/shared/pricing";
import { nextSlot } from "@repo/shared/slots";

import type { Bindings, PostJob } from "../types";
import { type AppContext, type AppEnv, dbFor, requireUser } from "./shared";

const app = new Hono<AppEnv>();

app.post("/preSignedUrl", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const input = z
    .object({
      fileName: z.string().min(1),
      fileType: z.string().min(1),
      fileSize: z.number().max(200 * 1024 * 1024),
    })
    .parse(await c.req.json());
  const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "-");
  const key = `media/${user.id}/${Date.now()}-${crypto.randomUUID()}-${safeName}`;
  const query = new URLSearchParams({
    key,
    contentType: input.fileType,
  }).toString();
  return c.json({ url: `${c.env.API_URL}/api/media/upload?${query}`, key });
});

app.post("/delete/media", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const { mediaKey } = z
    .object({ mediaKey: z.string() })
    .parse(await c.req.json());
  if (!mediaKey.startsWith(`media/${user.id}/`))
    return c.json({ error: "Invalid media key" }, 400);
  await c.env.MEDIA_BUCKET.delete(mediaKey);
  return c.json({ message: "Media deleted successfully" });
});

function scheduleProblem(scheduleAt: string) {
  const time = Date.parse(scheduleAt);
  if (!Number.isFinite(time) || time <= Date.now())
    return "Choose a date and time in the future";
  if (time > Date.now() + MAX_SCHEDULE_DAYS * 86_400_000 + 5 * 60_000)
    return `You can schedule up to ${MAX_SCHEDULE_DAYS} days ahead`;
  return undefined;
}

const queueDelay = (scheduleAt: string) =>
  Math.max(
    0,
    Math.min(
      43_200,
      Math.floor((new Date(scheduleAt).getTime() - Date.now()) / 1000)
    )
  );

async function postContentProblem(
  env: Bindings,
  userId: string,
  provider: Platform,
  content: { text: string; mediaKeys: string[] },
  described = new Map<string, { type: string; size: number }>()
) {
  const media = [];
  for (const key of content.mediaKeys) {
    if (!key.startsWith(`media/${userId}/`)) return "Invalid media key";
    let item = described.get(key);
    if (!item) {
      const object = await env.MEDIA_BUCKET.head(key);
      if (!object) return "Uploaded media was not found";
      item = {
        type: (object.httpMetadata?.contentType ?? "").split(";")[0]!.trim(),
        size: object.size,
      };
      described.set(key, item);
    }
    media.push(item);
  }
  return contentProblem(provider, content.text, media);
}

function draftProblem(
  userId: string,
  content: { text: string; mediaKeys: string[] }
) {
  if (!content.text.trim() && content.mediaKeys.length === 0)
    return "Add text or media to save a draft";
  if (content.mediaKeys.some((key) => !key.startsWith(`media/${userId}/`)))
    return "Invalid media key";
  return undefined;
}

async function exceedsQuota(
  db: ReturnType<typeof dbFor>,
  userId: string,
  adding: number,
  scheduling: boolean
) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const active = await db.subscription.findFirst({
    where: { userId, status: "active" },
    orderBy: { updatedAt: "desc" },
  });
  const [postCount, scheduledCount] = await Promise.all([
    db.post.count({
      where: {
        userId,
        status: { not: "DRAFT" },
        createdAt: { gte: monthStart },
      },
    }),
    db.post.count({
      where: {
        userId,
        status: { not: "DRAFT" },
        isScheduled: true,
        createdAt: { gte: monthStart },
      },
    }),
  ]);
  return exceedsPostLimits(
    getPlan(active?.planId),
    postCount + adding,
    scheduling ? scheduledCount + adding : 0
  );
}
const LIMIT_REACHED = "Monthly post limit reached. Please upgrade your plan.";

app.post("", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const form = await c.req.formData();
  const postText = String(form.get("postText") ?? "");
  const mediaKeys = z
    .array(z.string())
    .parse(JSON.parse(String(form.get("mediaKeys") || "[]")));
  const scheduleAt = String(form.get("scheduleAt") ?? "");
  const platformContent = z
    .record(
      z.enum(PLATFORMS),
      z.object({ text: z.string(), mediaKeys: z.array(z.string()) })
    )
    .parse(JSON.parse(String(form.get("platformContent") || "{}")));
  const useQueue = form.get("useQueue") === "true";
  if (useQueue && scheduleAt)
    return c.json({ error: "Choose a time or the queue, not both" }, 400);
  const scheduleError = scheduleAt ? scheduleProblem(scheduleAt) : undefined;
  if (scheduleError) return c.json({ error: scheduleError }, 400);
  const db = dbFor(c);
  const targets: { provider: Platform; connectionId: string | null }[] = [];
  const connectionIdsField = form.get("connectionIds");
  if (connectionIdsField !== null) {
    const connectionIds = z
      .array(z.string().min(1))
      .min(1)
      .refine((list) => new Set(list).size === list.length, {
        message: "Each account can only be chosen once",
      })
      .parse(JSON.parse(String(connectionIdsField)));
    const connections = await db.socialConnection.findMany({
      where: { id: { in: connectionIds }, userId: user.id, status: "ACTIVE" },
    });
    for (const id of connectionIds) {
      const connection = connections.find((item) => item.id === id);
      if (!connection)
        return c.json({ error: "Choose an account you have connected" }, 400);
      targets.push({
        provider: connection.provider === "x" ? "twitter" : connection.provider,
        connectionId: id,
      });
    }
  } else {
    const providers = z
      .array(z.enum(PLATFORMS))
      .min(1)
      .refine((list) => new Set(list).size === list.length, {
        message: "Each platform can only be chosen once",
      })
      .parse(JSON.parse(String(form.get("providers") || "[]")));
    for (const provider of providers)
      targets.push({ provider, connectionId: null });
  }
  const providers = [...new Set(targets.map((target) => target.provider))];
  const groupId = crypto.randomUUID();
  if (form.get("draft") === "true") {
    for (const provider of providers) {
      const problem = draftProblem(
        user.id,
        platformContent[provider] ?? { text: postText, mediaKeys }
      );
      if (problem) return c.json({ error: problem }, 400);
    }
    const results = [];
    for (const { provider, connectionId } of targets) {
      const content = platformContent[provider] ?? {
        text: postText,
        mediaKeys,
      };
      const post = await db.post.create({
        data: {
          userId: user.id,
          text: content.text,
          mediaKeys: content.mediaKeys,
          provider,
          connectionId,
          groupId,
          status: "DRAFT",
        },
      });
      results.push({
        provider,
        jobId: post.id,
        status: "draft",
        scheduledFor: null,
      });
    }
    return c.json({ results });
  }
  const described = new Map<string, { type: string; size: number }>();
  for (const provider of providers) {
    const problem = await postContentProblem(
      c.env,
      user.id,
      provider,
      platformContent[provider] ?? { text: postText, mediaKeys },
      described
    );
    if (problem) return c.json({ error: problem }, 400);
  }
  const times = targets.map(() => scheduleAt);
  if (useQueue) {
    const slots = await db.postingSlot.findMany({
      where: { userId: user.id },
    });
    if (!slots.length)
      return c.json({ error: "Add posting times in Preferences first" }, 400);
    const now = new Date();
    for (const [index, { provider, connectionId }] of targets.entries()) {
      const taken = await db.post.findMany({
        where: {
          userId: user.id,
          status: "PENDING",
          provider,
          connectionId,
          scheduledFor: { gt: now },
        },
        select: { scheduledFor: true },
      });
      const at = nextSlot(
        slots,
        taken.flatMap((post) => (post.scheduledFor ? [post.scheduledFor] : [])),
        now
      );
      if (!at)
        return c.json(
          {
            error:
              "No free posting time in the next 30 days. Add more in Preferences.",
          },
          400
        );
      times[index] = at.toISOString();
    }
  }
  if (
    await exceedsQuota(
      db,
      user.id,
      targets.length,
      Boolean(scheduleAt) || useQueue
    )
  )
    return c.json({ error: LIMIT_REACHED }, 403);

  const results = [];
  for (const [index, { provider, connectionId }] of targets.entries()) {
    const at = times[index]!;
    const delaySeconds = at ? queueDelay(at) : 0;
    const content = platformContent[provider] ?? { text: postText, mediaKeys };
    const post = await db.post.create({
      data: {
        userId: user.id,
        text: content.text,
        mediaKeys: content.mediaKeys,
        provider,
        connectionId,
        groupId,
        scheduledFor: at ? new Date(at) : null,
        isScheduled: Boolean(at),
      },
    });
    const job: PostJob = {
      provider,
      postText: content.text,
      mediaKeys: content.mediaKeys,
      userId: user.id,
      postId: post.id,
      scheduledFor: at || undefined,
    };
    await c.env.CROSSPOSTHUB_QUEUE.send(
      job,
      delaySeconds ? { delaySeconds } : undefined
    );
    await db.notification.create({
      data: {
        userId: user.id,
        type: "POST_STATUS_PROCESSING",
        message: `Processing post for ${provider}`,
      },
    });
    results.push({
      provider,
      jobId: post.id,
      status: "queued",
      scheduledFor: at || null,
    });
  }
  return c.json({ results });
});

const editableWhere = (id: string, userId: string) => ({
  id,
  userId,
  OR: [
    { status: "DRAFT" as const },
    {
      status: "PENDING" as const,
      isScheduled: true,
      scheduledFor: { gt: new Date(Date.now() + 60_000) },
    },
  ],
});
const NOT_EDITABLE = "This post can no longer be changed";

async function findOwnPost(c: AppContext, id: string, userId: string) {
  const post = await dbFor(c).post.findFirst({ where: { id, userId } });
  if (!post) return undefined;
  const editable =
    post.status === "DRAFT" ||
    (post.status === "PENDING" &&
      post.isScheduled &&
      !!post.scheduledFor &&
      new Date(post.scheduledFor).getTime() > Date.now() + 60_000);
  return { post, editable };
}

app.patch("/:id", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const input = z
    .object({
      text: z.string().optional(),
      mediaKeys: z.array(z.string()).optional(),
      scheduledAt: z.string().optional(),
    })
    .refine((value) => Object.values(value).some((v) => v !== undefined), {
      message: "Nothing to change",
    })
    .parse(await c.req.json());
  const found = await findOwnPost(c, c.req.param("id"), user.id);
  if (!found) return c.json({ error: "Post not found" }, 404);
  const { post } = found;
  const provider = PLATFORMS.find((id) => id === post.provider);
  if (!found.editable || !provider) return c.json({ error: NOT_EDITABLE }, 409);

  const text = input.text ?? post.text ?? "";
  const mediaKeys =
    input.mediaKeys ?? (post.mediaKeys as string[] | null) ?? [];
  const data: {
    text?: string;
    mediaKeys?: string[];
    scheduledFor?: Date;
    jobId?: string;
  } = {};
  const draft = post.status === "DRAFT";
  if (draft && input.scheduledAt !== undefined)
    return c.json({ error: "Publish the draft to schedule it" }, 400);
  if (input.text !== undefined || input.mediaKeys !== undefined) {
    const problem = draft
      ? draftProblem(user.id, { text, mediaKeys })
      : await postContentProblem(c.env, user.id, provider, {
          text,
          mediaKeys,
        });
    if (problem) return c.json({ error: problem }, 400);
    data.text = text;
    data.mediaKeys = mediaKeys;
  }
  if (input.scheduledAt !== undefined) {
    const problem = scheduleProblem(input.scheduledAt);
    if (problem) return c.json({ error: problem }, 400);
    const jobId = crypto.randomUUID();
    const job: PostJob = {
      provider,
      postText: text,
      mediaKeys,
      userId: user.id,
      postId: post.id,
      scheduledFor: input.scheduledAt,
      jobId,
    };
    const delaySeconds = queueDelay(input.scheduledAt);
    await c.env.CROSSPOSTHUB_QUEUE.send(
      job,
      delaySeconds ? { delaySeconds } : undefined
    );
    data.scheduledFor = new Date(input.scheduledAt);
    data.jobId = jobId;
  }
  const { count } = await dbFor(c).post.updateMany({
    where: editableWhere(post.id, user.id),
    data,
  });
  if (!count) return c.json({ error: NOT_EDITABLE }, 409);
  return c.json({ message: "Post updated" });
});

app.delete("/:id", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const found = await findOwnPost(c, c.req.param("id"), user.id);
  if (!found) return c.json({ error: "Post not found" }, 404);
  if (!found.editable) return c.json({ error: NOT_EDITABLE }, 409);
  const { count } = await dbFor(c).post.deleteMany({
    where: editableWhere(found.post.id, user.id),
  });
  if (!count) return c.json({ error: NOT_EDITABLE }, 409);
  return c.json({ message: "Post cancelled" });
});

app.post("/:id/publish", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const { scheduledAt } = z
    .object({ scheduledAt: z.string().optional() })
    .parse(await c.req.json().catch(() => ({})));
  const db = dbFor(c);
  const post = await db.post.findFirst({
    where: { id: c.req.param("id"), userId: user.id },
  });
  if (!post) return c.json({ error: "Post not found" }, 404);
  const provider = PLATFORMS.find((id) => id === post.provider);
  const notDraft = { error: "Only drafts can be published this way" };
  if (post.status !== "DRAFT" || !provider) return c.json(notDraft, 409);
  const scheduleError = scheduledAt ? scheduleProblem(scheduledAt) : undefined;
  if (scheduleError) return c.json({ error: scheduleError }, 400);
  const text = post.text ?? "";
  const mediaKeys = (post.mediaKeys as string[] | null) ?? [];
  const problem = await postContentProblem(c.env, user.id, provider, {
    text,
    mediaKeys,
  });
  if (problem) return c.json({ error: problem }, 400);
  if (await exceedsQuota(db, user.id, 1, Boolean(scheduledAt)))
    return c.json({ error: LIMIT_REACHED }, 403);
  const jobId = crypto.randomUUID();
  const { count } = await db.post.updateMany({
    where: { id: post.id, userId: user.id, status: "DRAFT" },
    data: {
      status: "PENDING",
      isScheduled: Boolean(scheduledAt),
      scheduledFor: scheduledAt ? new Date(scheduledAt) : null,
      jobId,
      createdAt: new Date(),
    },
  });
  if (!count) return c.json(notDraft, 409);
  const job: PostJob = {
    provider,
    postText: text,
    mediaKeys,
    userId: user.id,
    postId: post.id,
    scheduledFor: scheduledAt,
    jobId,
  };
  const delaySeconds = scheduledAt ? queueDelay(scheduledAt) : 0;
  try {
    await c.env.CROSSPOSTHUB_QUEUE.send(
      job,
      delaySeconds ? { delaySeconds } : undefined
    );
  } catch (error) {
    await db.post.updateMany({
      where: { id: post.id, userId: user.id, jobId },
      data: { status: "DRAFT", isScheduled: false, scheduledFor: null },
    });
    throw error;
  }
  return c.json({
    provider,
    jobId: post.id,
    status: "queued",
    scheduledFor: scheduledAt ?? null,
  });
});

app.post("/:id/retry", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const db = dbFor(c);
  const post = await db.post.findFirst({
    where: { id: c.req.param("id"), userId: user.id },
  });
  if (!post) return c.json({ error: "Post not found" }, 404);
  const provider = PLATFORMS.find((id) => id === post.provider);
  const notFailed = { error: "Only failed posts can be retried" };
  if (post.status !== "FAILED" || !provider) return c.json(notFailed, 409);
  const jobId = crypto.randomUUID();
  const { count } = await db.post.updateMany({
    where: { id: post.id, userId: user.id, status: "FAILED" },
    data: { status: "PENDING", jobId, scheduledFor: null },
  });
  if (!count) return c.json(notFailed, 409);
  const job: PostJob = {
    provider,
    postText: post.text ?? "",
    mediaKeys: (post.mediaKeys as string[] | null) ?? [],
    userId: user.id,
    postId: post.id,
    jobId,
  };
  try {
    await c.env.CROSSPOSTHUB_QUEUE.send(job);
  } catch (error) {
    await db.post.updateMany({
      where: { id: post.id, userId: user.id, jobId },
      data: { status: "FAILED" },
    });
    throw error;
  }
  return c.json({ provider, jobId: post.id, status: "queued" });
});

app.get("", async (c) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const intQuery = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
  };
  const take = Math.min(50, Math.max(1, intQuery(c.req.query("limit"), 10)));
  const skip = Math.max(0, intQuery(c.req.query("offset"), 0));
  const posts = await dbFor(c).post.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take,
    skip,
  });
  return c.json({
    ScheduledPosts: posts.filter((post) => post.isScheduled),
    PendingPosts: posts.filter((post) => post.status === "PENDING"),
    FailedPosts: posts.filter((post) => post.status === "FAILED"),
    SuccessPosts: posts.filter((post) => post.status === "SUCCESS"),
    DraftPosts: posts.filter((post) => post.status === "DRAFT"),
  });
});

export default app;
