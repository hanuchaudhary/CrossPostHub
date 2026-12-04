import { expect, test } from "bun:test";

import admin from "../../../apps/api/src/routes/admin";
import announcement from "../../../apps/api/src/routes/announcement";
import contact from "../../../apps/api/src/routes/contact";
import { harness, isolate, json } from "../support";

isolate();

const form = { name: "Asha", email: "Asha@Example.test", message: "Hello" };

function asAdmin() {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ id: "user-2", role: "ADMIN" });
  return h;
}

test("message routes refuse a normal user", async () => {
  const h = harness(admin, "/admin");
  h.db.user.findUnique.mockResolvedValue({ role: "USER" });
  const response = await h.request(
    "/admin/messages/notify",
    json({ message: "Hi" })
  );
  expect(response.status).toBe(403);
  expect(h.db.$executeRaw).not.toHaveBeenCalled();
});

test("a notification can go to one user", async () => {
  const h = asAdmin();
  h.db.notification.create.mockResolvedValue({});
  const response = await h.request(
    "/admin/messages/notify",
    json({ message: " Hi ", userId: "user-2" })
  );
  expect(await response.json()).toEqual({ sent: 1 });
  expect(h.db.notification.create).toHaveBeenCalledWith({
    data: { userId: "user-2", type: "SYSTEM_ALERT", message: "Hi" },
  });
  expect(h.db.$executeRaw).not.toHaveBeenCalled();
});

test("a notification to everyone is one insert with a bound message", async () => {
  const h = asAdmin();
  h.db.$executeRaw.mockResolvedValue(42);
  const response = await h.request(
    "/admin/messages/notify",
    json({ message: "'); DROP TABLE \"User\"; --" })
  );
  expect(await response.json()).toEqual({ sent: 42 });
  const [sql, message] = h.db.$executeRaw.mock.calls[0]!;
  expect(sql.join("?")).not.toContain("DROP");
  expect(message).toBe("'); DROP TABLE \"User\"; --");
});

test("publishing an announcement replaces the active one", async () => {
  const h = asAdmin();
  h.db.announcement.updateMany.mockResolvedValue({ count: 1 });
  h.db.announcement.create.mockResolvedValue({});
  const response = await h.request(
    "/admin/messages/announcements",
    json({ message: "New feature" })
  );
  expect(response.status).toBe(201);
  expect(h.db.announcement.updateMany).toHaveBeenCalledWith({
    where: { active: true },
    data: { active: false },
  });
});

test("the announcement needs a session", async () => {
  const h = harness(announcement, "/announcement", false);
  expect((await h.request("/announcement")).status).toBe(401);
});

test("the contact form saves a message without a session", async () => {
  const h = harness(contact, "/contact", false);
  h.db.contactMessage.create.mockResolvedValue({ id: "m1" });
  h.db.contactMessage.count.mockResolvedValue(1);
  const response = await h.request("/contact", {
    ...json(form),
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": "203.0.113.7",
    },
  });
  expect(response.status).toBe(201);
  const { data } = h.db.contactMessage.create.mock.calls[0]![0];
  expect(data.email).toBe("asha@example.test");
  expect(data.ipHash).toHaveLength(64);
  expect(data.ipHash).not.toContain("203.0.113.7");
});

test("the contact form drops messages over the hourly limit", async () => {
  const h = harness(contact, "/contact", false);
  h.db.contactMessage.create.mockResolvedValue({ id: "m4" });
  h.db.contactMessage.count.mockResolvedValue(4);
  h.db.contactMessage.delete.mockResolvedValue({});
  const response = await h.request("/contact", json(form));
  expect(response.status).toBe(429);
  expect(h.db.contactMessage.delete).toHaveBeenCalledWith({
    where: { id: "m4" },
  });
});

test("the contact form rejects bad input", async () => {
  const h = harness(contact, "/contact", false);
  const response = await h.request(
    "/contact",
    json({ ...form, email: "nope" })
  );
  expect(response.status).toBe(400);
  expect(h.db.contactMessage.create).not.toHaveBeenCalled();
});
