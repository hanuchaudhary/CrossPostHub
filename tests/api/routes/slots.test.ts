import { expect, test } from "bun:test";

import slots from "../../../apps/api/src/routes/slots";
import { harness, isolate, json } from "../support";

isolate();

for (const [method, init] of [
  ["GET", undefined],
  ["PUT", json({ slots: [] }, "PUT")],
] as const) {
  test(`slots rejects unauthenticated ${method}`, async () => {
    const h = harness(slots, "/slots", false);
    expect((await h.request("/slots", init ?? { method })).status).toBe(401);
  });
}

test("slots lists only the user's posting times", async () => {
  const h = harness(slots, "/slots");
  const rows = [{ weekday: 1, minute: 540, timeZone: "Europe/Berlin" }];
  h.db.postingSlot.findMany.mockResolvedValue(rows);
  const response = await h.request("/slots");
  expect(await response.json()).toEqual({ slots: rows });
  expect(h.db.postingSlot.findMany.mock.calls[0]![0].where).toEqual({
    userId: "user-1",
  });
});

test("slots replaces the user's posting times", async () => {
  const h = harness(slots, "/slots");
  h.db.postingSlot.deleteMany.mockResolvedValue({ count: 2 });
  h.db.postingSlot.createMany.mockResolvedValue({ count: 1 });
  const slot = { weekday: 2, minute: 600, timeZone: "Asia/Kolkata" };
  const response = await h.request("/slots", json({ slots: [slot] }, "PUT"));
  expect(response.status).toBe(200);
  expect(h.db.postingSlot.deleteMany).toHaveBeenCalledWith({
    where: { userId: "user-1" },
  });
  expect(h.db.postingSlot.createMany).toHaveBeenCalledWith({
    data: [{ ...slot, userId: "user-1" }],
  });
});

test("slots validates weekday, minute, zone, duplicates and count", async () => {
  const h = harness(slots, "/slots");
  const ok = { weekday: 1, minute: 60, timeZone: "UTC" };
  for (const list of [
    [{ ...ok, weekday: 7 }],
    [{ ...ok, minute: 1440 }],
    [{ ...ok, minute: 1.5 }],
    [{ ...ok, timeZone: "Mars/Olympus" }],
    [ok, ok],
    Array.from({ length: 51 }, (_, minute) => ({ ...ok, minute })),
  ]) {
    expect(
      (await h.request("/slots", json({ slots: list }, "PUT"))).status
    ).toBe(400);
  }
  expect(h.db.postingSlot.deleteMany).not.toHaveBeenCalled();
  expect(h.db.postingSlot.createMany).not.toHaveBeenCalled();
});
