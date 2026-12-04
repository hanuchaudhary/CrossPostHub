import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireUser, type AppEnv } from "./shared";

const app = new Hono<AppEnv>();

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || end < start) return "unsatisfiable";
  return { offset: start, length: end - start + 1 };
}

app.put(
  "/upload",
  bodyLimit({ maxSize: 200 * 1024 * 1024 }),
  async (c) => {
    const user = await requireUser(c);
    if (!user) return c.json({ error: "Unauthorized" }, 401);

    const key = c.req.query("key");
    if (!key?.startsWith(`media/${user.id}/`)) {
      return c.json({ error: "Invalid media key" }, 400);
    }

    const contentLength = Number(c.req.header("content-length") ?? 0);
    if (contentLength > 200 * 1024 * 1024) {
      return c.json({ error: "File size exceeds 200 MB limit" }, 413);
    }

    await c.env.MEDIA_BUCKET.put(key, c.req.raw.body, {
      httpMetadata: {
        contentType:
          c.req.query("contentType") ||
          c.req.header("content-type") ||
          "application/octet-stream",
      },
    });

    return c.json({ success: true, key });
  },
);

app.get("/file", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const key = c.req.query("key");
  if (!key?.startsWith(`media/${user.id}/`)) {
    return c.json({ error: "Invalid media key" }, 400);
  }

  const requested = c.req.header("range");
  let range: { offset: number; length: number } | null = null;
  let size = 0;
  if (requested) {
    const head = await c.env.MEDIA_BUCKET.head(key);
    if (!head) return c.json({ error: "Media not found" }, 404);
    size = head.size;
    const parsed = byteRange(requested, size);
    if (parsed === "unsatisfiable")
      return new Response(null, {
        status: 416,
        headers: { "content-range": `bytes */${size}` },
      });
    range = parsed;
  }

  const object = await c.env.MEDIA_BUCKET.get(
    key,
    range ? { range } : undefined,
  );
  if (!object) return c.json({ error: "Media not found" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  // Keys are immutable (timestamp + uuid), so the browser can cache them.
  headers.set("cache-control", "private, max-age=86400, immutable");
  headers.set("accept-ranges", "bytes");
  if (!range) return new Response(object.body, { headers });
  headers.set(
    "content-range",
    `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`,
  );
  headers.set("content-length", String(range.length));
  return new Response(object.body, { status: 206, headers });
});

export default app;
