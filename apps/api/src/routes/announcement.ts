import { Hono } from "hono";

import { type AppEnv, dbFor, requireUser } from "./shared";

const app = new Hono<AppEnv>();

app.get("/", async (c) => {
  if (!requireUser(c)) return c.json({ error: "Unauthorized" }, 401);
  const announcement = await dbFor(c).announcement.findFirst({
    where: { active: true },
    orderBy: { createdAt: "desc" },
    select: { id: true, message: true },
  });
  return c.json({ announcement });
});

export default app;
