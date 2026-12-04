import { expect, test } from "bun:test";

import { nextSlot } from "../../../packages/shared/slots";

const NY = "America/New_York";

test("nextSlot picks the earliest weekly time after now", () => {
  const now = new Date("2026-03-04T12:00:00Z");
  const slots = [
    { weekday: 5, minute: 9 * 60, timeZone: NY },
    { weekday: 3, minute: 9 * 60, timeZone: NY },
  ];
  expect(nextSlot(slots, [], now)).toEqual(new Date("2026-03-04T14:00:00Z"));
});

test("nextSlot skips taken times", () => {
  const now = new Date("2026-03-04T12:00:00Z");
  const slots = [{ weekday: 3, minute: 9 * 60, timeZone: NY }];
  expect(nextSlot(slots, [new Date("2026-03-04T14:00:00Z")], now)).toEqual(
    new Date("2026-03-11T13:00:00Z")
  );
});

test("nextSlot wraps around the week", () => {
  const now = new Date("2026-01-03T20:00:00Z");
  const slots = [{ weekday: 1, minute: 8 * 60 + 30, timeZone: "UTC" }];
  expect(nextSlot(slots, [], now)).toEqual(new Date("2026-01-05T08:30:00Z"));
});

test("nextSlot keeps the local time across both DST changes", () => {
  const slot = [{ weekday: 0, minute: 9 * 60, timeZone: NY }];
  expect(nextSlot(slot, [], new Date("2026-03-07T12:00:00Z"))).toEqual(
    new Date("2026-03-08T13:00:00Z")
  );
  expect(nextSlot(slot, [], new Date("2026-10-31T12:00:00Z"))).toEqual(
    new Date("2026-11-01T14:00:00Z")
  );
});

test("nextSlot skips a time that does not exist and takes the first of a repeated one", () => {
  expect(
    nextSlot(
      [{ weekday: 0, minute: 2 * 60 + 30, timeZone: NY }],
      [],
      new Date("2026-03-07T12:00:00Z")
    )
  ).toEqual(new Date("2026-03-15T06:30:00Z"));
  expect(
    nextSlot(
      [{ weekday: 0, minute: 90, timeZone: NY }],
      [],
      new Date("2026-10-31T12:00:00Z")
    )
  ).toEqual(new Date("2026-11-01T05:30:00Z"));
});

test("nextSlot returns null when nothing fits in 30 days", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const slot = { weekday: 4, minute: 60, timeZone: "UTC" };
  const taken = [0, 1, 2, 3, 4].map(
    (week) => new Date(Date.UTC(2026, 0, 1 + week * 7, 1))
  );
  expect(nextSlot([slot], taken, now)).toBeNull();
  expect(nextSlot([], [], now)).toBeNull();
});
