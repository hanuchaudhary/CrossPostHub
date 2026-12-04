import { expect, test } from "bun:test";

import posts from "../../../apps/api/src/routes/posts";
import { harness, isolate, json } from "../support";

isolate();

function form(overrides: Record<string, string | undefined> = {}): RequestInit {
  const body = new FormData();
  for (const [key, value] of Object.entries({
    postText: "Hello",
    providers: '["twitter"]',
    mediaKeys: "[]",
    ...overrides,
  }))
    if (value !== undefined) body.set(key, value);
  return { method: "POST", body };
}
function ready() {
  const h = harness(posts, "/post");
  h.db.subscription.findFirst.mockResolvedValue(null);
  h.db.post.count.mockResolvedValue(0);
  h.db.post.create.mockResolvedValue({ id: "post-1" });
  h.db.notification.create.mockResolvedValue({});
  return h;
}

for (const [method, path] of [
  ["GET", "/post"],
  ["POST", "/post"],
  ["POST", "/post/preSignedUrl"],
  ["POST", "/post/delete/media"],
  ["PATCH", "/post/post-1"],
  ["DELETE", "/post/post-1"],
  ["POST", "/post/post-1/retry"],
  ["POST", "/post/post-1/publish"],
]) {
  test(`posts rejects unauthenticated ${method} ${path}`, async () => {
    const h = harness(posts, "/post", false);
    expect((await h.request(path!, { method })).status).toBe(401);
    expect(h.db.post.create).not.toHaveBeenCalled();
  });
}

test("posts creates an upload URL scoped to the current user", async () => {
  const h = ready();
  const response = await h.request(
    "/post/preSignedUrl",
    json({ fileName: "my image.jpg", fileType: "image/jpeg", fileSize: 100 })
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as { key: string; url: string };
  expect(body.key).toMatch(/^media\/user-1\/.*-my-image.jpg$/);
  const url = new URL(body.url);
  expect(url.origin).toBe(h.env.API_URL);
  expect(url.searchParams.get("key")).toBe(body.key);
  expect(url.searchParams.get("contentType")).toBe("image/jpeg");
  expect(
    (
      await h.request(
        "/post/preSignedUrl",
        json({
          fileName: "big.jpg",
          fileType: "image/jpeg",
          fileSize: 201 * 1024 * 1024,
        })
      )
    ).status
  ).toBe(400);
});

test("posts deletes owned media and rejects another user's key", async () => {
  const h = ready();
  expect(
    (
      await h.request(
        "/post/delete/media",
        json({ mediaKey: "media/other/photo.jpg" })
      )
    ).status
  ).toBe(400);
  expect(h.MEDIA_BUCKET.delete).not.toHaveBeenCalled();
  expect(
    (
      await h.request(
        "/post/delete/media",
        json({ mediaKey: "media/user-1/photo.jpg" })
      )
    ).status
  ).toBe(200);
  expect(h.MEDIA_BUCKET.delete).toHaveBeenCalledWith("media/user-1/photo.jpg");
});

test("posts validates providers, content, and malformed embedded JSON before writing", async () => {
  const h = ready();
  for (const input of [
    { providers: "[]" },
    { providers: '["unknown"]' },
    { mediaKeys: "{" },
    { postText: "" },
  ]) {
    expect((await h.request("/post", form(input))).status).toBe(400);
  }
  expect(h.db.post.create).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts queues each selected provider and returns its job", async () => {
  const h = ready();
  h.db.post.create
    .mockResolvedValueOnce({ id: "post-twitter" })
    .mockResolvedValueOnce({ id: "post-bluesky" });
  const response = await h.request(
    "/post",
    form({ providers: '["twitter","bluesky"]' })
  );
  expect(response.status).toBe(200);
  expect(((await response.json()) as { results: unknown[] }).results).toEqual([
    {
      provider: "twitter",
      jobId: "post-twitter",
      status: "queued",
      scheduledFor: null,
    },
    {
      provider: "bluesky",
      jobId: "post-bluesky",
      status: "queued",
      scheduledFor: null,
    },
  ]);
  expect(h.CROSSPOSTHUB_QUEUE.send).toHaveBeenCalledTimes(2);
  expect(h.CROSSPOSTHUB_QUEUE.send.mock.calls[0]![0]).toMatchObject({
    userId: "user-1",
    provider: "twitter",
    postId: "post-twitter",
    postText: "Hello",
  });
  expect(h.db.notification.create).toHaveBeenCalledTimes(2);
});

for (const [title, limit] of [
  ["Free", 25],
  ["Pro", 60],
] as const) {
  test(`posts enforces ${title} monthly limits before writing`, async () => {
    const h = ready();
    h.db.subscription.findFirst.mockResolvedValue({
      planId: title.toLowerCase(),
    });
    h.db.post.count.mockResolvedValueOnce(limit - 1).mockResolvedValueOnce(0);
    expect(
      (await h.request("/post", form({ providers: '["twitter","linkedin"]' })))
        .status
    ).toBe(403);
    expect(h.db.post.create).not.toHaveBeenCalled();
  });
}

test("posts enforces scheduled limits and permits Premium usage", async () => {
  const h = ready();
  h.db.post.count.mockResolvedValueOnce(0).mockResolvedValueOnce(5);
  expect(
    (
      await h.request(
        "/post",
        form({ scheduleAt: new Date(Date.now() + 60_000).toISOString() })
      )
    ).status
  ).toBe(403);
  h.db.subscription.findFirst.mockResolvedValue({ planId: "premium" });
  h.db.post.count.mockResolvedValue(1000);
  expect((await h.request("/post", form())).status).toBe(200);
});

test("posts persists schedules and caps the initial queue delay", async () => {
  const h = ready();
  const scheduleAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  expect((await h.request("/post", form({ scheduleAt }))).status).toBe(200);
  expect(h.db.post.create.mock.calls[0]![0].data).toMatchObject({
    userId: "user-1",
    isScheduled: true,
    scheduledFor: new Date(scheduleAt),
  });
  expect(h.CROSSPOSTHUB_QUEUE.send.mock.calls[0]![1]).toEqual({
    delaySeconds: 43_200,
  });
});

test("posts lists user-scoped status groups and clamps pagination", async () => {
  const h = ready();
  const rows = [
    { id: "1", status: "PENDING", isScheduled: true },
    { id: "2", status: "SUCCESS" },
    { id: "3", status: "FAILED" },
    { id: "4", status: "DRAFT" },
  ];
  h.db.post.findMany.mockResolvedValue(rows);
  const response = await h.request("/post?limit=200&offset=-10");
  expect(await response.json()).toEqual({
    ScheduledPosts: [rows[0]],
    PendingPosts: [rows[0]],
    SuccessPosts: [rows[1]],
    FailedPosts: [rows[2]],
    DraftPosts: [rows[3]],
  });
  expect(h.db.post.findMany.mock.calls[0]![0]).toMatchObject({
    where: { userId: "user-1" },
    take: 50,
    skip: 0,
  });
});

test("posts persists and queues each platform's caption and images", async () => {
  const h = ready();
  h.MEDIA_BUCKET.head.mockImplementation(async () => ({
    size: 1024,
    httpMetadata: { contentType: "image/png" },
  }));
  const platformContent = {
    twitter: { text: "Short caption", mediaKeys: ["media/user-1/x.png"] },
    linkedin: {
      text: "A longer professional caption",
      mediaKeys: ["media/user-1/linkedin.png"],
    },
  };
  const response = await h.request(
    "/post",
    form({
      postText: "",
      providers: '["twitter","linkedin"]',
      platformContent: JSON.stringify(platformContent),
    })
  );
  expect(response.status).toBe(200);
  for (const [index, provider] of (
    ["twitter", "linkedin"] as const
  ).entries()) {
    expect(h.db.post.create.mock.calls[index]![0].data).toMatchObject({
      provider,
      text: platformContent[provider].text,
      mediaKeys: platformContent[provider].mediaKeys,
    });
    expect(h.CROSSPOSTHUB_QUEUE.send.mock.calls[index]![0]).toMatchObject({
      provider,
      postText: platformContent[provider].text,
      mediaKeys: platformContent[provider].mediaKeys,
    });
  }
});

test("posts validates all platform content and schedules before writing", async () => {
  const h = ready();
  for (const input of [
    { scheduleAt: "invalid" },
    { scheduleAt: new Date(Date.now() - 60_000).toISOString() },
    {
      platformContent: JSON.stringify({
        twitter: { text: "x".repeat(281), mediaKeys: [] },
      }),
    },
    {
      platformContent: JSON.stringify({
        twitter: { text: " ", mediaKeys: [] },
      }),
    },
    { platformContent: "{" },
  ]) {
    expect((await h.request("/post", form(input))).status).toBe(400);
  }
  expect(h.db.post.create).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts rejects media the platform can't take and media owned by someone else", async () => {
  const h = ready();
  h.MEDIA_BUCKET.head.mockImplementation(async () => ({
    size: 1024,
    httpMetadata: { contentType: "video/mp4" },
  }));
  const bluesky = await h.request(
    "/post",
    form({
      providers: '["bluesky"]',
      platformContent: JSON.stringify({
        bluesky: { text: "Hi", mediaKeys: ["media/user-1/clip.mp4"] },
      }),
    })
  );
  expect(bluesky.status).toBe(400);
  expect(await bluesky.json()).toEqual({ error: "Bluesky doesn't take videos." });
  const pinterest = await h.request(
    "/post",
    form({ providers: '["pinterest"]', postText: "No photo" })
  );
  expect(await pinterest.json()).toEqual({ error: "Pinterest needs a photo." });
  const stolen = await h.request(
    "/post",
    form({
      providers: '["twitter"]',
      platformContent: JSON.stringify({
        twitter: { text: "Hi", mediaKeys: ["media/user-2/photo.png"] },
      }),
    })
  );
  expect(stolen.status).toBe(400);
  expect(h.db.post.create).not.toHaveBeenCalled();
});

test("posts rejects a platform chosen twice and schedules past the window", async () => {
  const h = ready();
  const tooFar = new Date(Date.now() + 31 * 86_400_000).toISOString();
  for (const input of [
    { providers: '["twitter","twitter"]' },
    { scheduleAt: tooFar },
  ]) {
    expect((await h.request("/post", form(input))).status).toBe(400);
  }
  expect(h.db.post.create).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts accepts a schedule just inside the window", async () => {
  const h = ready();
  const inside = new Date(Date.now() + 29 * 86_400_000).toISOString();
  expect((await h.request("/post", form({ scheduleAt: inside }))).status).toBe(
    200
  );
});

test("posts list falls back to defaults for non-numeric paging", async () => {
  const h = ready();
  h.db.post.findMany.mockResolvedValue([]);
  const response = await h.request("/post?limit=abc&offset=xyz");
  expect(response.status).toBe(200);
  expect(h.db.post.findMany.mock.calls[0]![0]).toMatchObject({
    take: 10,
    skip: 0,
  });
});

test("posts creates one post per chosen account, even two on one platform", async () => {
  const h = ready();
  h.db.socialConnection.findMany.mockResolvedValue([
    { id: "conn-a", provider: "x" },
    { id: "conn-b", provider: "x" },
  ]);
  h.db.post.create
    .mockResolvedValueOnce({ id: "post-a" })
    .mockResolvedValueOnce({ id: "post-b" });
  const response = await h.request(
    "/post",
    form({ connectionIds: '["conn-a","conn-b"]' })
  );
  expect(response.status).toBe(200);
  expect(h.db.socialConnection.findMany).toHaveBeenCalledWith({
    where: { id: { in: ["conn-a", "conn-b"] }, userId: "user-1", status: "ACTIVE" },
  });
  expect(h.db.post.create.mock.calls.map((call) => call[0].data)).toMatchObject([
    { provider: "twitter", connectionId: "conn-a" },
    { provider: "twitter", connectionId: "conn-b" },
  ]);
  expect(h.CROSSPOSTHUB_QUEUE.send).toHaveBeenCalledTimes(2);
  const groups = h.db.post.create.mock.calls.map(
    (call) => call[0].data.groupId
  );
  expect(groups[0]).toEqual(expect.any(String));
  expect(groups[1]).toBe(groups[0]);
});

for (const draft of [undefined, "true"]) {
  test(`posts gives each submit its own group (draft=${draft})`, async () => {
    const h = ready();
    const body = () => form({ providers: '["twitter","linkedin"]', draft });
    await h.request("/post", body());
    await h.request("/post", body());
    const groups = h.db.post.create.mock.calls.map(
      (call) => call[0].data.groupId
    );
    expect(groups).toHaveLength(4);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[2]).toBe(groups[3]);
    expect(groups[0]).not.toBe(groups[2]);
  });
}

test("posts rejects duplicate, foreign, or inactive accounts before writing", async () => {
  const h = ready();
  h.db.socialConnection.findMany.mockResolvedValue([
    { id: "conn-a", provider: "x" },
  ]);
  for (const connectionIds of ['["conn-a","conn-a"]', '["conn-a","other"]', "[]"]) {
    expect((await h.request("/post", form({ connectionIds }))).status).toBe(400);
  }
  expect(h.db.post.create).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts counts each chosen account against the monthly limit", async () => {
  const h = ready();
  h.db.socialConnection.findMany.mockResolvedValue([
    { id: "conn-a", provider: "x" },
    { id: "conn-b", provider: "x" },
  ]);
  h.db.post.count.mockResolvedValueOnce(24).mockResolvedValueOnce(0);
  expect(
    (await h.request("/post", form({ connectionIds: '["conn-a","conn-b"]' })))
      .status
  ).toBe(403);
  expect(h.db.post.create).not.toHaveBeenCalled();
});

function scheduled(overrides: Record<string, unknown> = {}) {
  return {
    id: "post-1",
    userId: "user-1",
    provider: "twitter",
    text: "Hello",
    mediaKeys: [],
    status: "PENDING",
    isScheduled: true,
    scheduledFor: new Date(Date.now() + 3_600_000),
    jobId: null,
    ...overrides,
  };
}
function expectEditableWhere(where: any) {
  expect(where).toMatchObject({
    id: "post-1",
    userId: "user-1",
    OR: [
      { status: "DRAFT" },
      { status: "PENDING", isScheduled: true },
    ],
  });
  expect(where.OR[1].scheduledFor.gt).toBeInstanceOf(Date);
}
function editing(post: Record<string, unknown> | null = scheduled()) {
  const h = ready();
  h.db.post.findFirst.mockResolvedValue(post);
  h.db.post.updateMany.mockResolvedValue({ count: 1 });
  h.db.post.deleteMany.mockResolvedValue({ count: 1 });
  return h;
}

test("posts edit and cancel return 404 for another user's post", async () => {
  const h = editing(null);
  expect(
    (await h.request("/post/post-1", json({ text: "New" }, "PATCH"))).status
  ).toBe(404);
  expect((await h.request("/post/post-1", { method: "DELETE" })).status).toBe(
    404
  );
  expect(h.db.post.findFirst).toHaveBeenCalledWith({
    where: { id: "post-1", userId: "user-1" },
  });
  expect(h.db.post.updateMany).not.toHaveBeenCalled();
  expect(h.db.post.deleteMany).not.toHaveBeenCalled();
});

for (const [title, post] of [
  ["posted", scheduled({ status: "SUCCESS" })],
  ["failed", scheduled({ status: "FAILED" })],
  ["due within 60 s", scheduled({ scheduledFor: new Date(Date.now() + 30_000) })],
  ["not scheduled", scheduled({ isScheduled: false, scheduledFor: null })],
] as const) {
  test(`posts edit and cancel return 409 for a ${title} post`, async () => {
    const h = editing(post);
    expect(
      (await h.request("/post/post-1", json({ text: "New" }, "PATCH"))).status
    ).toBe(409);
    expect((await h.request("/post/post-1", { method: "DELETE" })).status).toBe(
      409
    );
    expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
  });
}

test("posts edit returns 409 when the post changed before the update", async () => {
  const h = editing();
  h.db.post.updateMany.mockResolvedValue({ count: 0 });
  h.db.post.deleteMany.mockResolvedValue({ count: 0 });
  expect(
    (await h.request("/post/post-1", json({ text: "New" }, "PATCH"))).status
  ).toBe(409);
  expect((await h.request("/post/post-1", { method: "DELETE" })).status).toBe(
    409
  );
});

test("posts edit updates text and media only on the row", async () => {
  const h = editing();
  h.MEDIA_BUCKET.head.mockResolvedValue({
    size: 100,
    httpMetadata: { contentType: "image/png" },
  });
  const response = await h.request(
    "/post/post-1",
    json({ text: "New", mediaKeys: ["media/user-1/a.png"] }, "PATCH")
  );
  expect(response.status).toBe(200);
  const update = h.db.post.updateMany.mock.calls[0]![0];
  expectEditableWhere(update.where);
  expect(update.data).toEqual({
    text: "New",
    mediaKeys: ["media/user-1/a.png"],
  });
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts edit rejects invalid media and content", async () => {
  const h = editing();
  for (const body of [
    { mediaKeys: ["media/other/a.png"] },
    { mediaKeys: ["media/user-1/missing.png"] },
    { text: "x".repeat(281) },
    { text: "" },
    {},
  ]) {
    expect(
      (await h.request("/post/post-1", json(body, "PATCH"))).status
    ).toBe(400);
  }
  expect(h.db.post.updateMany).not.toHaveBeenCalled();
});

test("posts reschedule sends one message with a new job id, then updates", async () => {
  const h = editing();
  const scheduledAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const response = await h.request(
    "/post/post-1",
    json({ scheduledAt }, "PATCH")
  );
  expect(response.status).toBe(200);
  expect(h.CROSSPOSTHUB_QUEUE.send).toHaveBeenCalledTimes(1);
  const [job, options] = h.CROSSPOSTHUB_QUEUE.send.mock.calls[0]!;
  const data = h.db.post.updateMany.mock.calls[0]![0].data;
  expect(job).toMatchObject({
    postId: "post-1",
    userId: "user-1",
    provider: "twitter",
    scheduledFor: scheduledAt,
    jobId: data.jobId,
  });
  expect(options).toEqual({ delaySeconds: 43_200 });
  expect(data.scheduledFor).toEqual(new Date(scheduledAt));
  expect(typeof data.jobId).toBe("string");
});

test("posts reschedule applies the create schedule rules", async () => {
  const h = editing();
  for (const scheduledAt of [
    new Date(Date.now() - 60_000).toISOString(),
    new Date(Date.now() + 31 * 86_400_000).toISOString(),
    "soon",
  ]) {
    expect(
      (await h.request("/post/post-1", json({ scheduledAt }, "PATCH"))).status
    ).toBe(400);
  }
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts cancel deletes the scheduled row only when still editable", async () => {
  const h = editing();
  expect((await h.request("/post/post-1", { method: "DELETE" })).status).toBe(
    200
  );
  expectEditableWhere(h.db.post.deleteMany.mock.calls[0]![0].where);
  expect(h.MEDIA_BUCKET.delete).not.toHaveBeenCalled();
});

test("posts retry returns 404 for another user's post and 409 unless failed", async () => {
  const h = editing(null);
  expect(
    (await h.request("/post/post-1/retry", { method: "POST" })).status
  ).toBe(404);
  for (const status of ["PENDING", "SUCCESS"]) {
    h.db.post.findFirst.mockResolvedValue(scheduled({ status }));
    expect(
      (await h.request("/post/post-1/retry", { method: "POST" })).status
    ).toBe(409);
  }
  h.db.post.findFirst.mockResolvedValue(scheduled({ status: "FAILED" }));
  h.db.post.updateMany.mockResolvedValue({ count: 0 });
  expect(
    (await h.request("/post/post-1/retry", { method: "POST" })).status
  ).toBe(409);
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts retry requeues a failed post once with a new job id", async () => {
  const h = editing(scheduled({ status: "FAILED", text: "Again" }));
  const response = await h.request("/post/post-1/retry", { method: "POST" });
  expect(response.status).toBe(200);
  const update = h.db.post.updateMany.mock.calls[0]![0];
  expect(update.where).toEqual({
    id: "post-1",
    userId: "user-1",
    status: "FAILED",
  });
  expect(update.data).toMatchObject({ status: "PENDING", scheduledFor: null });
  expect(update.data.isScheduled).toBeUndefined();
  expect(h.CROSSPOSTHUB_QUEUE.send).toHaveBeenCalledTimes(1);
  const [job, options] = h.CROSSPOSTHUB_QUEUE.send.mock.calls[0]!;
  expect(job).toMatchObject({
    postId: "post-1",
    userId: "user-1",
    provider: "twitter",
    postText: "Again",
    jobId: update.data.jobId,
  });
  expect(options).toBeUndefined();
  expect(h.db.post.create).not.toHaveBeenCalled();
});

test("posts retry restores FAILED when the queue send fails", async () => {
  const h = editing(scheduled({ status: "FAILED" }));
  h.CROSSPOSTHUB_QUEUE.send.mockRejectedValue(new Error("queue down"));
  const response = await h.request("/post/post-1/retry", { method: "POST" });
  expect(response.status).toBe(500);
  const jobId = h.db.post.updateMany.mock.calls[0]![0].data.jobId;
  expect(h.db.post.updateMany.mock.calls[1]![0]).toEqual({
    where: { id: "post-1", userId: "user-1", jobId },
    data: { status: "FAILED" },
  });
});

test("posts saves drafts without platform rules, quota, queue or notification", async () => {
  const h = ready();
  const response = await h.request(
    "/post",
    form({ draft: "true", postText: "x".repeat(400) })
  );
  expect(response.status).toBe(200);
  expect(h.db.post.create.mock.calls[0]![0].data).toMatchObject({
    status: "DRAFT",
    provider: "twitter",
  });
  expect(h.db.post.count).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
  expect(h.db.notification.create).not.toHaveBeenCalled();
});

test("posts drafts still need a platform, content and the user's own media", async () => {
  const h = ready();
  for (const input of [
    { draft: "true", providers: "[]" },
    { draft: "true", postText: "  " },
    { draft: "true", mediaKeys: '["media/other/a.png"]' },
  ]) {
    expect((await h.request("/post", form(input))).status).toBe(400);
  }
  expect(h.db.post.create).not.toHaveBeenCalled();
});

test("posts monthly limits ignore drafts", async () => {
  const h = ready();
  expect((await h.request("/post", form())).status).toBe(200);
  for (const call of h.db.post.count.mock.calls)
    expect(call[0].where.status).toEqual({ not: "DRAFT" });
});

test("posts edit and cancel accept drafts but drafts cannot be rescheduled", async () => {
  const h = editing(
    scheduled({ status: "DRAFT", isScheduled: false, scheduledFor: null })
  );
  expect(
    (await h.request("/post/post-1", json({ text: "x".repeat(400) }, "PATCH")))
      .status
  ).toBe(200);
  expect(
    (
      await h.request(
        "/post/post-1",
        json(
          { scheduledAt: new Date(Date.now() + 86_400_000).toISOString() },
          "PATCH"
        )
      )
    ).status
  ).toBe(400);
  expect((await h.request("/post/post-1", { method: "DELETE" })).status).toBe(
    200
  );
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

function drafted(overrides: Record<string, unknown> = {}) {
  return editing(
    scheduled({
      status: "DRAFT",
      isScheduled: false,
      scheduledFor: null,
      ...overrides,
    })
  );
}

test("posts publish returns 404 and 409 unless the post is the user's draft", async () => {
  const h = editing(null);
  expect(
    (await h.request("/post/post-1/publish", json({}))).status
  ).toBe(404);
  h.db.post.findFirst.mockResolvedValue(scheduled());
  expect(
    (await h.request("/post/post-1/publish", json({}))).status
  ).toBe(409);
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts publishing a draft checks content rules and quota", async () => {
  const h = drafted({ text: "x".repeat(281) });
  expect(
    (await h.request("/post/post-1/publish", json({}))).status
  ).toBe(400);
  h.db.post.findFirst.mockResolvedValue(
    scheduled({ status: "DRAFT", isScheduled: false, scheduledFor: null })
  );
  h.db.post.count.mockResolvedValueOnce(25).mockResolvedValueOnce(0);
  expect(
    (await h.request("/post/post-1/publish", json({}))).status
  ).toBe(403);
  expect(h.db.post.updateMany).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts publishing a draft queues it now or at the chosen time", async () => {
  const h = drafted();
  expect(
    (await h.request("/post/post-1/publish", json({}))).status
  ).toBe(200);
  const now = h.db.post.updateMany.mock.calls[0]![0];
  expect(now.where).toEqual({ id: "post-1", userId: "user-1", status: "DRAFT" });
  expect(now.data).toMatchObject({
    status: "PENDING",
    isScheduled: false,
    scheduledFor: null,
  });
  expect(now.data.createdAt).toBeInstanceOf(Date);
  expect(h.CROSSPOSTHUB_QUEUE.send.mock.calls[0]).toEqual([
    expect.objectContaining({ postId: "post-1", jobId: now.data.jobId }),
    undefined,
  ]);

  const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
  expect(
    (await h.request("/post/post-1/publish", json({ scheduledAt }))).status
  ).toBe(200);
  const later = h.db.post.updateMany.mock.calls[1]![0].data;
  expect(later).toMatchObject({
    isScheduled: true,
    scheduledFor: new Date(scheduledAt),
  });
  expect(h.CROSSPOSTHUB_QUEUE.send.mock.calls[1]![1]).toEqual({
    delaySeconds: 43_200,
  });
});

function queueing() {
  const h = ready();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const slotTime = new Date(
    Date.UTC(
      tomorrow.getUTCFullYear(),
      tomorrow.getUTCMonth(),
      tomorrow.getUTCDate(),
      10
    )
  );
  h.db.postingSlot.findMany.mockResolvedValue([
    { weekday: slotTime.getUTCDay(), minute: 600, timeZone: "UTC" },
  ]);
  h.db.socialConnection.findMany.mockResolvedValue([
    { id: "conn-a", provider: "x" },
    { id: "conn-b", provider: "linkedin" },
  ]);
  const taken: Record<string, Date[]> = { "conn-a": [slotTime], "conn-b": [] };
  h.db.post.findMany.mockImplementation(async (input) =>
    taken[input.where.connectionId]!.map((scheduledFor) => ({ scheduledFor }))
  );
  return { h, slotTime, taken };
}

test("posts queue gives each account its own next free slot", async () => {
  const { h, slotTime } = queueing();
  const response = await h.request(
    "/post",
    form({ connectionIds: '["conn-a","conn-b"]', useQueue: "true" })
  );
  expect(response.status).toBe(200);
  expect(h.db.postingSlot.findMany.mock.calls[0]![0].where).toEqual({
    userId: "user-1",
  });
  expect(h.db.post.findMany.mock.calls[0]![0].where).toMatchObject({
    userId: "user-1",
    status: "PENDING",
    connectionId: "conn-a",
  });
  const created = h.db.post.create.mock.calls.map((call) => call[0].data);
  expect(created).toMatchObject([
    {
      connectionId: "conn-a",
      isScheduled: true,
      scheduledFor: new Date(slotTime.getTime() + 7 * 86_400_000),
    },
    { connectionId: "conn-b", isScheduled: true, scheduledFor: slotTime },
  ]);
  expect(h.db.post.count).toHaveBeenCalledTimes(2);
});

test("posts queue creates nothing when one account has no free slot", async () => {
  const { h, slotTime, taken } = queueing();
  taken["conn-b"] = [0, 1, 2, 3, 4].map(
    (week) => new Date(slotTime.getTime() + week * 7 * 86_400_000)
  );
  const response = await h.request(
    "/post",
    form({ connectionIds: '["conn-a","conn-b"]', useQueue: "true" })
  );
  expect(response.status).toBe(400);
  expect(h.db.post.create).not.toHaveBeenCalled();
  expect(h.CROSSPOSTHUB_QUEUE.send).not.toHaveBeenCalled();
});

test("posts queue needs posting times and cannot be combined with a time", async () => {
  const { h } = queueing();
  h.db.postingSlot.findMany.mockResolvedValue([]);
  expect(
    (await h.request("/post", form({ useQueue: "true" }))).status
  ).toBe(400);
  expect(
    (
      await h.request(
        "/post",
        form({
          useQueue: "true",
          scheduleAt: new Date(Date.now() + 86_400_000).toISOString(),
        })
      )
    ).status
  ).toBe(400);
  expect(h.db.post.create).not.toHaveBeenCalled();
});
