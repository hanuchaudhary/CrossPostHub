import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, dbFor, requireUser } from "./shared";

const app = new Hono<AppEnv>();

const validTimeZone = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
};

const slotList = z
  .array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      minute: z.number().int().min(0).max(1439),
      timeZone: z.string().min(1).refine(validTimeZone, "Unknown time zone"),
    })
  )
  .max(50)
  .refine(
    (slots) =>
      new Set(slots.map((slot) => `${slot.weekday}:${slot.minute}`)).size ===
      slots.length,
    "Each posting time can only be added once"
  );

app.get("", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const slots = await dbFor(c).postingSlot.findMany({
    where: { userId: user.id },
    orderBy: [{ weekday: "asc" }, { minute: "asc" }],
    select: { weekday: true, minute: true, timeZone: true },
  });
  return c.json({ slots });
});

app.put("", async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const { slots } = z.object({ slots: slotList }).parse(await c.req.json());
  const db = dbFor(c);
  await db.postingSlot.deleteMany({ where: { userId: user.id } });
  if (slots.length)
    await db.postingSlot.createMany({
      data: slots.map((slot) => ({ ...slot, userId: user.id })),
    });
  return c.json({ slots });
});

export default app;
