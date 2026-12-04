import { expect, test } from "bun:test";

import { betterAuth } from "../../../apps/api/node_modules/better-auth";
import { memoryAdapter } from "../../../apps/api/node_modules/better-auth/dist/adapters/memory-adapter/index.mjs";
import { adminPlugin } from "../../../apps/api/src/lib/admin-plugin";

async function setup() {
  const store: Record<string, any[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const auth = betterAuth({
    baseURL: "http://localhost:8787",
    secret: "test-secret-at-least-32-characters-long",
    database: memoryAdapter(store),
    emailAndPassword: { enabled: true },
    plugins: [adminPlugin()],
  });
  const call = (path: string, body: unknown, cookie = "") =>
    auth.handler(
      new Request(`http://localhost:8787/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:8787",
          cookie,
        },
        body: JSON.stringify(body),
      })
    );
  const cookies = (response: Response) =>
    response.headers
      .getSetCookie()
      .filter((value) => !value.includes("Max-Age=0"))
      .map((value) => value.split(";")[0])
      .join("; ");
  const join = async (email: string) => {
    const response = await call("/sign-up/email", {
      email,
      password: "test-password-1234",
      name: email,
    });
    const user = store.user!.find((item) => item.email === email);
    return { user, cookie: cookies(response) };
  };
  return { store, call, cookies, join };
}

test("only an admin can log in as a user, and can return", async () => {
  const { call, cookies, join } = await setup();
  const boss = await join("boss@example.test");
  const member = await join("member@example.test");
  expect(member.user.role).toBe("USER");
  expect(
    (
      await call(
        "/admin/impersonate-user",
        { userId: boss.user.id },
        member.cookie
      )
    ).status
  ).toBe(403);
  boss.user.role = "ADMIN";
  const started = await call(
    "/admin/impersonate-user",
    { userId: member.user.id },
    boss.cookie
  );
  expect(started.status).toBe(200);
  const stopped = await call("/admin/stop-impersonating", {}, cookies(started));
  expect(stopped.status).toBe(200);
  expect(((await stopped.json()) as any).user.email).toBe("boss@example.test");
});

test("the plugin's other admin endpoints stay closed", async () => {
  const { call, join } = await setup();
  const boss = await join("boss@example.test");
  const member = await join("member@example.test");
  boss.user.role = "ADMIN";
  for (const [path, body] of [
    ["/admin/remove-user", { userId: member.user.id }],
    ["/admin/ban-user", { userId: member.user.id }],
    ["/admin/set-role", { userId: member.user.id, role: "ADMIN" }],
    [
      "/admin/set-user-password",
      { userId: member.user.id, newPassword: "another-password-1" },
    ],
  ] as const)
    expect((await call(path, body, boss.cookie)).status).toBe(403);
});

test("a banned user cannot sign in", async () => {
  const { call, join } = await setup();
  const member = await join("member@example.test");
  member.user.banned = true;
  expect(
    (
      await call("/sign-in/email", {
        email: "member@example.test",
        password: "test-password-1234",
      })
    ).status
  ).toBe(403);
});
