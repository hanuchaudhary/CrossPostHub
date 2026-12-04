import { Hono } from "hono";

import { isAdmin } from "../../lib/plan";
import { type AppEnv, dbFor, requireUser } from "../shared";
import billing from "./billing";
import connections from "./connections";
import messages from "./messages";
import platforms from "./platforms";
import posts from "./posts";
import stats from "./stats";
import users from "./users";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  const user = requireUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (!(await isAdmin(dbFor(c), user.id)))
    return c.json({ error: "Forbidden" }, 403);
  await next();
});

app.get("/overview", async (c) => {
  const db = dbFor(c);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [users, newUsers, posts, scheduled, failed] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: since } } }),
    db.post.count({ where: { status: { not: "DRAFT" } } }),
    db.post.count({ where: { status: "PENDING", isScheduled: true } }),
    db.post.count({ where: { status: "FAILED" } }),
  ]);
  return c.json({ users, newUsers, posts, scheduled, failed });
});

app.route("/users", users);
app.route("/messages", messages);
app.route("/billing", billing);
app.route("/stats", stats);
app.route("/posts", posts);
app.route("/connections", connections);
app.route("/platforms", platforms);

export default app;
