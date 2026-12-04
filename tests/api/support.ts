import { afterEach, beforeEach, mock, spyOn } from "bun:test";
import { Hono } from "hono";
import type { PrismaClient } from "../../apps/api/generated/prisma/client";
import type { AppEnv } from "../../apps/api/src/routes/shared";
import type { Bindings } from "../../apps/api/src/types";
import {
  handleError,
  handleNotFound,
} from "../../apps/api/src/middleware/error-handler";

// Only fixture boundaries are loose: production requests and responses remain typed.
function operation() {
  return mock(async (_input: any): Promise<any> => {
    throw new Error("Unconfigured database operation");
  });
}
function delegate() {
  return {
    findFirst: operation(),
    findMany: operation(),
    findUnique: operation(),
    findUniqueOrThrow: operation(),
    create: operation(),
    createMany: operation(),
    update: operation(),
    updateMany: operation(),
    delete: operation(),
    deleteMany: operation(),
    count: operation(),
    upsert: operation(),
    groupBy: operation(),
  };
}
export function database() {
  return {
    post: delegate(),
    account: delegate(),
    socialConnection: delegate(),
    socialConnectState: delegate(),
    notification: delegate(),
    user: {
      ...delegate(),
      findUnique: mock(async (_input: any): Promise<any> => null),
    },
    transaction: delegate(),
    subscription: delegate(),
    postingSlot: delegate(),
    aiUsage: delegate(),
    session: delegate(),
    announcement: delegate(),
    contactMessage: delegate(),
    $executeRaw: mock(async (..._input: any[]): Promise<number> => 0),
    webhookEvent: {
      ...delegate(),
      findUnique: mock(async (_input: any): Promise<any> => null),
      upsert: mock(async (_input: any): Promise<any> => ({})),
    },
    platformSetting: {
      ...delegate(),
      findMany: mock(async (_input: any): Promise<any> => []),
    },
  };
}
export type TestDatabase = ReturnType<typeof database>;
export function asPrisma(db: TestDatabase): PrismaClient {
  return db as unknown as PrismaClient;
}

export function bindings() {
  const resources = {
    CROSSPOSTHUB_QUEUE: {
      send: mock(async (_body: unknown, _options?: unknown) => {}),
    },
    MEDIA_BUCKET: {
      get: mock(async (_key: string): Promise<any> => null),
      head: mock(async (_key: string): Promise<any> => null),
      put: mock(async (_key: string, _body: unknown, _options?: unknown) => {}),
      delete: mock(async (_key: string | string[]) => {}),
      list: mock(async (_options?: unknown): Promise<any> => ({
        objects: [],
        truncated: false,
      })),
    },
  };
  const env = {
    ...resources,
    DB: {},
    API_URL: "https://api.example.com",
    CLIENT_URL: "https://app.example.com",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters-long",
    DODO_PAYMENTS_API_KEY: "test-key",
    DODO_PAYMENTS_WEBHOOK_KEY: "test-webhook-key",
    DODO_PAYMENTS_ENVIRONMENT: "test_mode",
    DODO_PRODUCT_PRO: "product-pro",
    DODO_PRODUCT_PREMIUM: "product-premium",
    R2_PUBLIC_URL: "https://cdn.example.com/",
    SOCIAL_TOKEN_KEY: btoa("0123456789abcdef0123456789abcdef"),
  } as unknown as Bindings;
  return { env, ...resources };
}

export function harness(
  router: Hono<AppEnv>,
  prefix = "/",
  authenticated = true,
) {
  const db = database();
  const resources = bindings();
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.notFound(handleNotFound);
  app.use("*", async (c, next) => {
    c.set("prisma", asPrisma(db));
    c.set(
      "session",
      authenticated
        ? ({
            user: {
              id: "user-1",
              email: "user@example.com",
              name: "Test User",
            },
          } as AppEnv["Variables"]["session"])
        : null,
    );
    await next();
  });
  app.route(prefix, router);
  return {
    db,
    app,
    ...resources,
    request: (path: string, init?: RequestInit) =>
      app.request(path, init, resources.env),
  };
}

export function json(body: unknown, method = "POST"): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

// Unexpected network access must fail instead of contacting live services.
export function isolate() {
  beforeEach(() => {
    spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Unexpected network request in API test"),
    );
    spyOn(console, "error").mockImplementation(() => {});
    spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    mock.restore();
  });
}
