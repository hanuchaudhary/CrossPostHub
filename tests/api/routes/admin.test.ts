import { expect, test } from "bun:test";

import admin from "../../../apps/api/src/routes/admin";
import { bucketStarts } from "../../../apps/api/src/routes/admin/stats";
import payment from "../../../apps/api/src/routes/payment";
import { harness, isolate, json } from "../support";

isolate();

test("admin routes require a session", async () => {
  const h = harness(admin, "/admin", false);
  expect((await h.request("/admin/overview")).status).toBe(401);
});

test("admin routes refuse a normal user before reading data", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "USER" });
  expect((await h.request("/admin/overview")).status).toBe(403);
  expect(h.db.post.count).not.toHaveBeenCalled();
});

test("admin overview returns totals", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "ADMIN" });
  h.db.user.count.mockResolvedValueOnce(5).mockResolvedValueOnce(2);
  h.db.post.count
    .mockResolvedValueOnce(30)
    .mockResolvedValueOnce(4)
    .mockResolvedValueOnce(1);
  expect(await (await h.request("/admin/overview")).json()).toEqual({
    users: 5,
    newUsers: 2,
    posts: 30,
    scheduled: 4,
    failed: 1,
  });
});

test("an admin has no plan limits", async () => {
  const h = harness(payment, "/payment");
  h.db.user.findUnique.mockResolvedValue({ role: "ADMIN" });
  h.db.post.count.mockResolvedValue(900);
  expect(await (await h.request("/payment/usage")).json()).toMatchObject({
    planId: "admin",
    posts: { used: 900, limit: null },
    scheduled: { used: 900, limit: null },
  });
  expect(await (await h.request("/payment/subscription")).json()).toEqual({
    status: "active",
    subscription: { planId: "admin" },
  });
});

function asAdmin() {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ id: "user-2", role: "ADMIN" });
  return h;
}

test("user routes refuse a normal user", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "USER" });
  for (const [method, path] of [
    ["GET", "/admin/users"],
    ["GET", "/admin/users/user-2"],
    ["POST", "/admin/users/user-2/ban"],
    ["DELETE", "/admin/users/user-2"],
  ])
    expect((await h.request(path!, { method })).status).toBe(403);
  expect(h.db.user.delete).not.toHaveBeenCalled();
});

test("user list filters and returns no secrets", async () => {
  const h = asAdmin();
  h.db.user.findMany.mockResolvedValue([
    {
      id: "user-2",
      subscriptions: [{ planId: "pro" }],
      socialConnections: [{ provider: "x" }, { provider: "x" }],
      _count: { posts: 4 },
    },
  ]);
  h.db.user.count.mockResolvedValue(1);
  const response = await h.request(
    "/admin/users?search=ana&plan=pro&role=USER&page=2"
  );
  expect(await response.json()).toEqual({
    total: 1,
    pageSize: 25,
    users: [{ id: "user-2", planId: "pro", providers: ["x"], posts: 4 }],
  });
  const query = h.db.user.findMany.mock.calls[0]![0];
  expect(query).toMatchObject({
    skip: 25,
    where: {
      role: "USER",
      subscriptions: { some: { status: "active", planId: "pro" } },
    },
  });
  expect(Object.keys(query.select)).not.toContain("accounts");
  expect(Object.keys(query.select)).not.toContain("sessions");
});

test("user list shows admins on the admin plan, outside plan filters", async () => {
  const h = asAdmin();
  h.db.user.findMany.mockResolvedValue([
    {
      id: "user-1",
      role: "ADMIN",
      subscriptions: [],
      socialConnections: [],
      _count: { posts: 0 },
    },
  ]);
  h.db.user.count.mockResolvedValue(1);
  const response = await h.request("/admin/users?plan=free");
  expect(
    ((await response.json()) as { users: { planId: string }[] }).users[0]!.planId
  ).toBe("admin");
  expect(h.db.user.findMany.mock.calls[0]![0].where.NOT).toEqual({
    role: "ADMIN",
  });
});

test("an admin cannot ban, delete, demote or log out themselves", async () => {
  const h = asAdmin();
  for (const [path, init] of [
    ["/admin/users/user-1/ban", { method: "POST" }],
    ["/admin/users/user-1/logout", { method: "POST" }],
    ["/admin/users/user-1", { method: "DELETE" }],
    ["/admin/users/user-1/role", json({ role: "USER" }, "PATCH")],
  ] as const)
    expect((await h.request(path, init)).status).toBe(400);
  expect(h.db.user.update).not.toHaveBeenCalled();
  expect(h.db.user.delete).not.toHaveBeenCalled();
});

test("ban marks the user and ends their sessions", async () => {
  const h = asAdmin();
  h.db.user.update.mockResolvedValue({});
  h.db.session.deleteMany.mockResolvedValue({ count: 2 });
  expect(
    (await h.request("/admin/users/user-2/ban", { method: "POST" })).status
  ).toBe(200);
  expect(h.db.user.update.mock.calls[0]![0].data).toEqual({ banned: true });
  expect(h.db.session.deleteMany.mock.calls[0]![0].where).toEqual({
    userId: "user-2",
  });
});

test("a given plan replaces the earlier given plan", async () => {
  const h = asAdmin();
  h.db.subscription.findFirst.mockResolvedValue(null);
  h.db.subscription.updateMany.mockResolvedValue({ count: 1 });
  h.db.subscription.create.mockResolvedValue({});
  expect(
    (
      await h.request(
        "/admin/users/user-2/plan",
        json({ planId: "premium" }, "PUT")
      )
    ).status
  ).toBe(200);
  expect(h.db.subscription.updateMany.mock.calls[0]![0].where).toEqual({
    userId: "user-2",
    dodoSubscriptionId: null,
    status: "active",
  });
  expect(h.db.subscription.create.mock.calls[0]![0].data).toEqual({
    userId: "user-2",
    planId: "premium",
    status: "active",
  });
});

test("a paying user's plan and account are left alone", async () => {
  const h = asAdmin();
  h.db.subscription.findFirst.mockResolvedValue({ id: "sub-paid" });
  expect(
    (
      await h.request(
        "/admin/users/user-2/plan",
        json({ planId: null }, "PUT")
      )
    ).status
  ).toBe(409);
  expect(
    (await h.request("/admin/users/user-2", { method: "DELETE" })).status
  ).toBe(409);
  expect(h.db.user.delete).not.toHaveBeenCalled();
});

test("delete removes media and the account", async () => {
  const h = asAdmin();
  h.db.subscription.findFirst.mockResolvedValue(null);
  h.db.session.deleteMany.mockResolvedValue({ count: 0 });
  h.db.socialConnection.findMany.mockResolvedValue([]);
  h.db.socialConnectState.deleteMany.mockResolvedValue({ count: 0 });
  h.db.user.delete.mockResolvedValue({});
  h.MEDIA_BUCKET.list.mockResolvedValue({
    objects: [{ key: "media/user-2/a.jpg" }],
    truncated: false,
  });
  expect(
    (await h.request("/admin/users/user-2", { method: "DELETE" })).status
  ).toBe(200);
  expect(h.MEDIA_BUCKET.list.mock.calls[0]![0]).toMatchObject({
    prefix: "media/user-2/",
  });
  expect(h.MEDIA_BUCKET.delete.mock.calls[0]![0]).toEqual([
    "media/user-2/a.jpg",
  ]);
  expect(h.db.user.delete).toHaveBeenCalled();
});

test("extra quota and reset change the monthly allowance", async () => {
  const h = harness(payment, "/payment");
  const resetAt = new Date();
  h.db.user.findUnique.mockResolvedValue({
    role: "USER",
    bonusPosts: 10,
    bonusScheduled: 2,
    usageResetAt: resetAt,
  });
  h.db.subscription.findFirst.mockResolvedValue(null);
  h.db.post.count.mockResolvedValue(1);
  expect(await (await h.request("/payment/usage")).json()).toMatchObject({
    posts: { used: 1, limit: 35 },
    scheduled: { used: 1, limit: 7 },
  });
  expect(h.db.post.count.mock.calls[0]![0].where.createdAt.gte).toEqual(
    resetAt
  );
});

test("post, connection and platform routes refuse a normal user", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "USER" });
  for (const [method, path] of [
    ["GET", "/admin/posts"],
    ["POST", "/admin/posts/p1/retry"],
    ["POST", "/admin/posts/p1/cancel"],
    ["DELETE", "/admin/posts/p1"],
    ["GET", "/admin/connections"],
    ["DELETE", "/admin/connections/c1"],
    ["GET", "/admin/platforms"],
    ["PUT", "/admin/platforms/x"],
  ])
    expect((await h.request(path!, { method })).status).toBe(403);
  expect(h.db.post.delete).not.toHaveBeenCalled();
});

test("post list filters by status, platform and owner", async () => {
  const h = asAdmin();
  h.db.post.findMany.mockResolvedValue([
    {
      id: "p1",
      status: "PENDING",
      scheduledFor: new Date(Date.now() - 3_600_000),
      updatedAt: new Date(),
      mediaKeys: ["media/user-2/a.jpg"],
      jobId: "job-secret",
    },
  ]);
  h.db.post.count.mockResolvedValue(1);
  const body = (await (
    await h.request("/admin/posts?status=failed&platform=instagram&search=ana")
  ).json()) as { posts: Record<string, unknown>[] };
  expect(body.posts[0]).toMatchObject({ stuck: true, mediaCount: 1 });
  expect(body.posts[0]).not.toHaveProperty("jobId");
  expect(h.db.post.findMany.mock.calls[0]![0].where).toMatchObject({
    status: "FAILED",
    provider: "instagram",
    user: { OR: expect.any(Array) },
  });
});

test("admin retry requeues a failed post only", async () => {
  const h = asAdmin();
  const post = {
    id: "p1",
    userId: "user-2",
    provider: "instagram",
    text: "Hi",
    mediaKeys: [],
    updatedAt: new Date(),
    scheduledFor: null,
  };
  h.db.post.findUnique.mockResolvedValue({ ...post, status: "SUCCESS" });
  expect(
    (await h.request("/admin/posts/p1/retry", { method: "POST" })).status
  ).toBe(409);
  h.db.post.findUnique.mockResolvedValue({ ...post, status: "FAILED" });
  h.db.post.updateMany.mockResolvedValue({ count: 1 });
  expect(
    (await h.request("/admin/posts/p1/retry", { method: "POST" })).status
  ).toBe(200);
  expect(h.CROSSPOSTHUB_QUEUE.send).toHaveBeenCalledTimes(1);
  expect(h.db.post.updateMany.mock.calls[0]![0].data).toMatchObject({
    status: "PENDING",
    error: null,
  });
});

test("removing a post keeps media another post still uses", async () => {
  const h = asAdmin();
  h.db.post.findUnique.mockResolvedValue({
    id: "p1",
    userId: "user-2",
    mediaKeys: ["media/user-2/a.jpg", "media/user-2/b.jpg"],
  });
  h.db.post.delete.mockResolvedValue({});
  h.db.post.findMany.mockResolvedValue([
    { mediaKeys: ["media/user-2/b.jpg"] },
  ]);
  expect(
    (await h.request("/admin/posts/p1", { method: "DELETE" })).status
  ).toBe(200);
  expect(h.MEDIA_BUCKET.delete.mock.calls[0]![0]).toEqual([
    "media/user-2/a.jpg",
  ]);
});

test("connection list never selects tokens", async () => {
  const h = asAdmin();
  h.db.socialConnection.findMany.mockResolvedValue([]);
  h.db.socialConnection.count.mockResolvedValue(0);
  expect((await h.request("/admin/connections")).status).toBe(200);
  const select = Object.keys(
    h.db.socialConnection.findMany.mock.calls[0]![0].select
  );
  expect(select).not.toContain("accessToken");
  expect(select).not.toContain("refreshToken");
  expect(select).not.toContain("meta");
});

test("a platform can be turned off", async () => {
  const h = asAdmin();
  h.db.platformSetting.upsert.mockResolvedValue({});
  expect(
    (await h.request("/admin/platforms/x", json({ enabled: false }, "PUT")))
      .status
  ).toBe(200);
  expect(h.db.platformSetting.upsert.mock.calls[0]![0].create).toEqual({
    provider: "x",
    enabled: false,
  });
  expect(
    (await h.request("/admin/platforms/nope", json({ enabled: false }, "PUT")))
      .status
  ).toBe(400);
});

test("billing and stats routes refuse a normal user", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "USER" });
  for (const path of [
    "/admin/billing/transactions",
    "/admin/billing/subscriptions",
    "/admin/billing/webhooks",
    "/admin/stats",
  ])
    expect((await h.request(path)).status).toBe(403);
});

test("subscriptions show which plans were given", async () => {
  const h = asAdmin();
  h.db.subscription.findMany.mockResolvedValue([
    { id: "s1", planId: "pro", dodoSubscriptionId: null },
    { id: "s2", planId: "premium", dodoSubscriptionId: "dodo-secret" },
  ]);
  h.db.subscription.count.mockResolvedValue(2);
  const response = await h.request(
    "/admin/billing/subscriptions?source=given"
  );
  const body = (await response.json()) as { rows: Record<string, unknown>[] };
  expect(body.rows.map((row) => row.given)).toEqual([true, false]);
  expect(JSON.stringify(body)).not.toContain("dodo-secret");
  expect(h.db.subscription.findMany.mock.calls[0]![0].where).toMatchObject({
    dodoSubscriptionId: null,
  });
});

test("stats count revenue from Dodo subscriptions only", async () => {
  const h = asAdmin();
  h.db.user.findMany.mockResolvedValue([{ createdAt: new Date() }]);
  h.db.post.findMany.mockResolvedValue([]);
  h.db.post.groupBy.mockResolvedValue([
    { provider: "instagram", status: "SUCCESS", _count: { _all: 3 } },
    { provider: "instagram", status: "FAILED", _count: { _all: 1 } },
  ]);
  h.db.subscription.findMany.mockResolvedValue([
    { userId: "a", planId: "pro" },
    { userId: "a", planId: "pro" },
    { userId: "b", planId: "premium" },
  ]);
  h.db.transaction.groupBy.mockResolvedValue([
    { currency: "USD", _sum: { amount: 3000, refundedAmount: 500 } },
  ]);
  const body = (await (await h.request("/admin/stats")).json()) as any;
  expect(body.signups).toHaveLength(30);
  expect(body.signups.at(-1).value).toBe(1);
  expect(body.platforms).toEqual([
    { provider: "instagram", success: 3, failed: 1, pending: 0 },
  ]);
  expect(body.revenue).toEqual({
    mrr: 40,
    paid: { pro: 1, premium: 1 },
    collected: [{ currency: "USD", amount: 3000, refunded: 500 }],
  });
  expect(
    h.db.subscription.findMany.mock.calls[0]![0].where.dodoSubscriptionId
  ).toEqual({ not: null });
});

test("buckets cover whole weeks and calendar months", () => {
  const now = new Date("2026-12-04T15:00:00Z");
  expect(bucketStarts("day", now).at(-1)!.toISOString()).toBe(
    "2026-12-04T00:00:00.000Z"
  );
  expect(bucketStarts("week", now).at(-1)!.toISOString()).toBe(
    "2026-11-30T00:00:00.000Z"
  );
  expect(bucketStarts("month", now)[0]!.toISOString()).toBe(
    "2026-01-01T00:00:00.000Z"
  );
});
