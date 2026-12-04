import { Hono } from "hono";
import { z } from "zod";

import { type AppContext, type AppEnv, dbFor } from "./shared";

const HOURLY_LIMIT = 3;

const body = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().max(200).email(),
  message: z.string().trim().min(1).max(2000),
});

async function hashIp(c: AppContext) {
  const ip = c.req.header("cf-connecting-ip");
  if (!ip) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${c.env.BETTER_AUTH_SECRET}:${ip}`)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

const app = new Hono<AppEnv>();

app.post("/", async (c) => {
  const data = body.parse(await c.req.json());
  const db = dbFor(c);
  const ipHash = await hashIp(c);
  const saved = await db.contactMessage.create({
    data: { ...data, ipHash },
  });
  const recent = await db.contactMessage.count({
    where: {
      OR: [{ email: data.email }, ...(ipHash ? [{ ipHash }] : [])],
      createdAt: { gte: new Date(Date.now() - 3_600_000) },
    },
  });
  if (recent > HOURLY_LIMIT) {
    await db.contactMessage.delete({ where: { id: saved.id } });
    return c.json(
      { error: "Too many messages. Please try again in an hour." },
      429
    );
  }
  return c.json({ success: true }, 201);
});

export default app;
