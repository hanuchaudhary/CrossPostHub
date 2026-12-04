import { MAX_SCHEDULE_DAYS } from "./platforms";

export type PostingSlot = { weekday: number; minute: number; timeZone: string };

const DAY_MS = 86_400_000;

function wallClock(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, Number(part.value)])
  );
  return Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!
  );
}

function instantFor(local: number, timeZone: string) {
  const candidates = [-1, 0, 1].map((hours) => {
    const guess = local + hours * 3_600_000;
    return local - (wallClock(new Date(guess), timeZone) - guess);
  });
  const matches = candidates
    .filter((time) => wallClock(new Date(time), timeZone) === local)
    .sort((a, b) => a - b);
  return matches.length ? new Date(matches[0]!) : null;
}

export function nextSlot(
  slots: readonly PostingSlot[],
  taken: readonly Date[],
  now: Date
): Date | null {
  const takenTimes = new Set(taken.map((date) => date.getTime()));
  const limit = now.getTime() + MAX_SCHEDULE_DAYS * DAY_MS;
  let best: Date | null = null;
  for (const slot of slots) {
    const today = wallClock(now, slot.timeZone);
    const midnight = today - (today % DAY_MS);
    for (let day = 0; day <= MAX_SCHEDULE_DAYS; day++) {
      const date = midnight + day * DAY_MS;
      if (new Date(date).getUTCDay() !== slot.weekday) continue;
      const at = instantFor(date + slot.minute * 60_000, slot.timeZone);
      if (!at || at <= now || at.getTime() > limit) continue;
      if (takenTimes.has(at.getTime())) continue;
      if (!best || at < best) best = at;
      break;
    }
  }
  return best;
}
