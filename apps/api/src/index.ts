import { Hono } from "hono";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";

import { createAuth } from "./lib/auth";
import { apiCors } from "./middleware/cors";
import { handleError, handleNotFound } from "./middleware/error-handler";
import { post as social } from "./modules/post";
import { consumePosts } from "./queue";
import admin from "./routes/admin";
import ai from "./routes/ai";
import announcement from "./routes/announcement";
import contact from "./routes/contact";
import media from "./routes/media";
import notifications from "./routes/notifications";
import payment from "./routes/payment";
import posts from "./routes/posts";
import {
  type AppEnv,
  prismaMiddleware,
  sessionMiddleware,
} from "./routes/shared";
import slots from "./routes/slots";
import type { Bindings, PostJob } from "./types";

const app = new Hono<AppEnv>();

app.use("*", logger());
const defaultHeaders = secureHeaders();
const mediaHeaders = secureHeaders({
  crossOriginResourcePolicy: "cross-origin",
});
app.use("*", (c, next) =>
  c.req.path === "/api/media/file"
    ? mediaHeaders(c, next)
    : defaultHeaders(c, next)
);
app.use("/api/*", apiCors);

app.onError(handleError);
app.notFound(handleNotFound);

app.get("/health", (c) => c.json({ status: "ok" }));

app.use("/api/*", prismaMiddleware);
app.use("/api/*", sessionMiddleware);

app.all("/api/auth/*", async (c) => {
  return createAuth(c.env, c.get("prisma")).handler(c.req.raw);
});

app.route("/api/notifications", notifications);
app.route("/api/payment", payment);
app.route("/api/post", social);
app.route("/api/post", posts);
app.route("/api/media", media);
app.route("/api/slots", slots);
app.route("/api/ai", ai);
app.route("/api/admin", admin);
app.route("/api/announcement", announcement);
app.route("/api/contact", contact);

export default {
  fetch: app.fetch,
  queue(batch: MessageBatch<PostJob>, env: Bindings) {
    return consumePosts(batch, env);
  },
};
