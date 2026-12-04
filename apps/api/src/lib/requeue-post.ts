import type { Platform } from "@repo/shared/platforms";

import type { Post, PrismaClient } from "../../generated/prisma/client";
import type { Bindings, PostJob } from "../types";

export async function requeuePost(
  db: PrismaClient,
  env: Bindings,
  post: Post,
  provider: Platform
) {
  const jobId = crypto.randomUUID();
  const { count } = await db.post.updateMany({
    where: { id: post.id, userId: post.userId, status: post.status },
    data: { status: "PENDING", jobId, scheduledFor: null, error: null },
  });
  if (!count) return false;
  const job: PostJob = {
    provider,
    postText: post.text ?? "",
    mediaKeys: (post.mediaKeys as string[] | null) ?? [],
    userId: post.userId,
    postId: post.id,
    jobId,
  };
  try {
    await env.CROSSPOSTHUB_QUEUE.send(job);
  } catch (error) {
    await db.post.updateMany({
      where: { id: post.id, userId: post.userId, jobId },
      data: { status: "FAILED" },
    });
    throw error;
  }
  return true;
}
