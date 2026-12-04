import {
  BlueskyProvider,
  CrossPostHub,
  FacebookProvider,
  InstagramProvider,
  LinkedInProvider,
  MastodonProvider,
  PinterestProvider,
  PublishError,
  TelegramProvider,
  ThreadsProvider,
  TikTokProvider,
  TwitterProvider,
} from "@repo/post";
import { PLATFORM_RULES } from "@repo/shared/platforms";

import type { PrismaClient } from "../generated/prisma/client";
import { getDb } from "./lib/db";
import { turnedOff } from "./lib/platforms";
import { getPublishingAccount } from "./lib/publishing-account";
import { pinterestApi } from "./modules/post/providers";
import type { Bindings, PostJob } from "./types";

let hub: CrossPostHub | undefined;

function crossposthubFor(env: Bindings) {
  hub ??= new CrossPostHub([
    new TwitterProvider(),
    new LinkedInProvider(),
    new InstagramProvider(),
    new ThreadsProvider(),
    new FacebookProvider(),
    new BlueskyProvider(),
    new MastodonProvider(),
    new PinterestProvider(undefined, pinterestApi(env)),
    new TikTokProvider(undefined, { audited: env.TIKTOK_AUDITED === "true" }),
    new TelegramProvider(),
  ]);
  return hub;
}

async function processPost(db: PrismaClient, env: Bindings, job: PostJob) {
  const post = await db.post.findFirst({
    where: { id: job.postId, userId: job.userId },
  });
  if (
    !post ||
    post.status === "SUCCESS" ||
    post.status === "DRAFT" ||
    (job.jobId ?? null) !== (post.jobId ?? null)
  )
    return;
  const owner = await db.user.findUnique({
    where: { id: job.userId },
    select: { banned: true },
  });
  if (owner?.banned) throw new PublishError("This account is suspended");
  if (post.scheduledFor) {
    const remainingSeconds = Math.floor(
      (new Date(post.scheduledFor).getTime() - Date.now()) / 1000
    );
    if (remainingSeconds > 0) {
      await env.CROSSPOSTHUB_QUEUE.send(job, {
        delaySeconds: Math.min(43_200, remainingSeconds),
      });
      return;
    }
  }
  const off = await turnedOff(db, [job.provider]);
  if (off) throw new PublishError(off);
  const mediaKeys = (post.mediaKeys as string[] | null) ?? [];

  const account = await getPublishingAccount(
    db,
    env,
    job,
    post.connectionId ?? null
  );

  await crossposthubFor(env).publish({
    provider: job.provider,
    account,
    text: post.text ?? "",
    media: mediaKeys.map((key) => ({
      async open() {
        if (!key.startsWith(`media/${job.userId}/`))
          throw new PublishError("Invalid media key for post owner");
        const object = await env.MEDIA_BUCKET.get(key);
        if (!object) throw new PublishError(`Media object not found: ${key}`);
        return {
          stream: object.body,
          size: object.size,
          contentType:
            object.httpMetadata?.contentType || "application/octet-stream",
        };
      },
      async getPublicUrl() {
        if (!key.startsWith(`media/${job.userId}/`))
          throw new PublishError("Invalid media key for post owner");
        if (!env.R2_PUBLIC_URL)
          throw new Error("R2_PUBLIC_URL is required to publish media by URL");
        const object = await env.MEDIA_BUCKET.head(key);
        if (!object) throw new Error(`Media object not found: ${key}`);
        return {
          url: `${env.R2_PUBLIC_URL.replace(/\/$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`,
          contentType:
            object.httpMetadata?.contentType || "application/octet-stream",
        };
      },
      async load() {
        if (!key.startsWith(`media/${job.userId}/`))
          throw new PublishError("Invalid media key for post owner");
        const object = await env.MEDIA_BUCKET.get(key);
        if (!object) throw new Error(`Media object not found: ${key}`);
        return {
          data: await object.arrayBuffer(),
          contentType: object.httpMetadata?.contentType || "image/jpeg",
        };
      },
    })),
  });
  await Promise.all([
    db.post.update({
      where: { id: job.postId },
      data: { status: "SUCCESS", provider: job.provider, error: null },
    }),
    db.notification.create({
      data: {
        userId: job.userId,
        type: "POST_STATUS_SUCCESS",
        message: `Your post has been published on ${PLATFORM_RULES[job.provider].name}.`,
      },
    }),
  ]);
}

export async function consumePosts(
  batch: MessageBatch<PostJob>,
  env: Bindings
) {
  const db = getDb(env.DB);
  for (let offset = 0; offset < batch.messages.length; offset += 2) {
    await Promise.all(
      batch.messages.slice(offset, offset + 2).map(async (message) => {
        try {
          await processPost(db, env, message.body);
          message.ack();
        } catch (error) {
          console.error("Post queue job failed", message.body.postId, error);
          if (
            message.attempts < 3 &&
            (!(error instanceof PublishError) || error.retryable)
          ) {
            message.retry({
              delaySeconds: Math.min(
                43_200,
                error instanceof PublishError &&
                  error.retryAfterSeconds !== undefined
                  ? Math.max(1, error.retryAfterSeconds)
                  : Math.min(300, 10 * 2 ** message.attempts)
              ),
            });
            return;
          }
          await Promise.all([
            db.post.update({
              where: { id: message.body.postId },
              data: {
                status: "FAILED",
                error:
                  error instanceof PublishError
                    ? error.message.slice(0, 500)
                    : "Publishing failed unexpectedly",
              },
            }),
            db.notification.create({
              data: {
                userId: message.body.userId,
                type: "POST_STATUS_FAILED",
                message: `Your post failed to publish on ${PLATFORM_RULES[message.body.provider].name}.`,
              },
            }),
          ]);
          message.ack();
        }
      })
    );
  }
}
