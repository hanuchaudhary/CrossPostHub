import { PLATFORMS } from "@repo/shared/platforms";

import type { SocialConnection } from "./api/post";
import type { Platform, Post } from "./types";

export function groupPosts(posts: readonly Post[]): Post[][] {
  const groups = new Map<string, Post[]>();
  for (const post of posts) {
    const key = post.groupId ?? post.id;
    const group = groups.get(key);
    if (group) group.push(post);
    else groups.set(key, [post]);
  }
  return [...groups.values()];
}

export const postTime = (post: Post) =>
  new Date(post.scheduledFor || post.createdAt).getTime();

export const earliest = (posts: readonly Post[]) =>
  Math.min(...posts.map(postTime));

const platformOf = (provider: string) =>
  provider === "x" ? "twitter" : provider;

export function draftSelection(
  drafts: readonly Post[],
  connections: readonly SocialConnection[]
) {
  const active = connections.filter((item) => item.status === "ACTIVE");
  const selected = new Set<string>();
  const missing: Post[] = [];
  for (const draft of drafts) {
    const match = active.find((item) =>
      draft.connectionId
        ? item.id === draft.connectionId
        : platformOf(item.provider) === draft.provider
    );
    if (match) selected.add(match.id);
    else missing.push(draft);
  }
  return { selected, missing };
}

export function draftContent(drafts: readonly Post[]) {
  const first = drafts[0]!;
  const signature = (post: Post) =>
    JSON.stringify([post.text ?? "", post.mediaKeys]);
  const customized = drafts.some(
    (draft) => signature(draft) !== signature(first)
  );
  const variants: Partial<Record<Platform, Post>> = {};
  if (customized)
    for (const draft of drafts)
      if (PLATFORMS.includes(draft.provider)) variants[draft.provider] ??= draft;
  return { shared: first, variants, customized };
}
