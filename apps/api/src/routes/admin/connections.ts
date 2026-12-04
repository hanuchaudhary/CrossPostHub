import { Hono } from "hono";
import { z } from "zod";

import { PROVIDER_IDS } from "../../modules/post/providers";
import { PostService } from "../../modules/post/service";
import { type AppEnv, dbFor } from "../shared";
import {
  matchingUser,
  owner,
  PAGE_SIZE,
  pageQuery,
  searchQuery,
} from "./shared";

const app = new Hono<AppEnv>();

app.get("/", async (c) => {
  const { status, platform, search, page } = z
    .object({
      status: z.enum(["ACTIVE", "NEEDS_REAUTH"]).optional(),
      platform: z.enum(PROVIDER_IDS).optional(),
      search: searchQuery,
      page: pageQuery,
    })
    .parse(c.req.query());
  const where = {
    ...(status ? { status } : {}),
    ...(platform ? { provider: platform } : {}),
    ...(search ? { user: matchingUser(search) } : {}),
  };
  const db = dbFor(c);
  const [connections, total, needsReauth] = await Promise.all([
    db.socialConnection.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        provider: true,
        name: true,
        avatarUrl: true,
        status: true,
        createdAt: true,
        user: owner,
      },
    }),
    db.socialConnection.count({ where }),
    db.socialConnection.count({ where: { status: "NEEDS_REAUTH" } }),
  ]);
  return c.json({ total, needsReauth, pageSize: PAGE_SIZE, connections });
});

app.delete("/:id", async (c) => {
  const db = dbFor(c);
  const id = c.req.param("id");
  const found = await db.socialConnection.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!found) return c.json({ error: "Connection not found" }, 404);
  await PostService.disconnect(db, c.env, found.userId, id);
  return c.json({ success: true });
});

export default app;
