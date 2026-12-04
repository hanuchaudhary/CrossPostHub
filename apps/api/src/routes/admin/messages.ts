import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, dbFor } from "../shared";
import { PAGE_SIZE, pageQuery } from "./shared";

const text = z.string().trim().min(1).max(500);

const app = new Hono<AppEnv>();

app.post("/notify", async (c) => {
  const { message, userId } = z
    .object({ message: text, userId: z.string().min(1).optional() })
    .parse(await c.req.json());
  const db = dbFor(c);
  if (userId) {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) return c.json({ error: "User not found" }, 404);
    await db.notification.create({
      data: { userId, type: "SYSTEM_ALERT", message },
    });
    return c.json({ sent: 1 });
  }
  const now = new Date().toISOString().replace("Z", "+00:00");
  const sent = await db.$executeRaw`
    INSERT INTO "Notification" ("userId", "type", "message", "createdAt", "updatedAt")
    SELECT "id", 'SYSTEM_ALERT', ${message}, ${now}, ${now}
    FROM "User" WHERE "banned" IS NOT TRUE`;
  return c.json({ sent });
});

app.get("/announcements", async (c) => {
  const announcements = await dbFor(c).announcement.findMany({
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return c.json({ announcements });
});

app.post("/announcements", async (c) => {
  const { message } = z.object({ message: text }).parse(await c.req.json());
  const db = dbFor(c);
  await db.announcement.updateMany({
    where: { active: true },
    data: { active: false },
  });
  await db.announcement.create({ data: { message } });
  return c.json({ success: true }, 201);
});

app.patch("/announcements/:id", async (c) => {
  const result = await dbFor(c).announcement.updateMany({
    where: { id: c.req.param("id") },
    data: { active: false },
  });
  if (!result.count) return c.json({ error: "Announcement not found" }, 404);
  return c.json({ success: true });
});

app.get("/contact", async (c) => {
  const { page, status } = z
    .object({
      page: pageQuery,
      status: z.enum(["open", "resolved"]).optional(),
    })
    .parse(c.req.query());
  const where = status ? { resolved: status === "resolved" } : {};
  const db = dbFor(c);
  const [total, open, rows] = await Promise.all([
    db.contactMessage.count({ where }),
    db.contactMessage.count({ where: { resolved: false } }),
    db.contactMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        email: true,
        message: true,
        resolved: true,
        createdAt: true,
      },
    }),
  ]);
  return c.json({ total, open, pageSize: PAGE_SIZE, rows });
});

app.patch("/contact/:id", async (c) => {
  const { resolved } = z
    .object({ resolved: z.boolean() })
    .parse(await c.req.json());
  const result = await dbFor(c).contactMessage.updateMany({
    where: { id: c.req.param("id") },
    data: { resolved },
  });
  if (!result.count) return c.json({ error: "Message not found" }, 404);
  return c.json({ success: true });
});

app.delete("/contact/:id", async (c) => {
  const result = await dbFor(c).contactMessage.deleteMany({
    where: { id: c.req.param("id") },
  });
  if (!result.count) return c.json({ error: "Message not found" }, 404);
  return c.json({ success: true });
});

export default app;
