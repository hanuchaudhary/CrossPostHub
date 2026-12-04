import { expect, test } from "bun:test";

import {
  draftContent,
  draftSelection,
  groupPosts,
} from "../../apps/web/src/lib/groups";

const post = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  text: "Hello",
  provider: "twitter" as const,
  status: "DRAFT" as const,
  isScheduled: false,
  scheduledFor: null,
  createdAt: "2026-01-01T00:00:00Z",
  mediaKeys: [] as string[],
  ...extra,
});

test("groups by submit and leaves older posts on their own", () => {
  const groups = groupPosts([
    post("a", { groupId: "g" }),
    post("b"),
    post("c", { groupId: "g" }),
    post("d", { groupId: null }),
  ]);
  expect(groups.map((group) => group.map((item) => item.id))).toEqual([
    ["a", "c"],
    ["b"],
    ["d"],
  ]);
});

test("draft accounts match by id, or by platform for older drafts", () => {
  const connections = [
    { id: "x-1", provider: "x", status: "ACTIVE" },
    { id: "x-2", provider: "x", status: "ACTIVE" },
    { id: "li", provider: "linkedin", status: "NEEDS_REAUTH" },
  ].map((item) => ({ ...item, name: item.id, avatarUrl: null })) as never;
  const gone = post("c", { provider: "linkedin", connectionId: "li" });
  const result = draftSelection(
    [post("a", { connectionId: "x-2" }), post("b"), gone],
    connections
  );
  expect([...result.selected]).toEqual(["x-2", "x-1"]);
  expect(result.missing).toEqual([gone]);
});

test("draft content is shared unless platforms differ", () => {
  const same = draftContent([post("a"), post("b", { provider: "linkedin" })]);
  expect(same.customized).toBe(false);
  const differing = draftContent([
    post("a"),
    post("b", { provider: "linkedin", text: "Longer" }),
  ]);
  expect(differing.customized).toBe(true);
  expect(differing.variants.linkedin?.id).toBe("b");
  expect(differing.variants.twitter?.id).toBe("a");
});
