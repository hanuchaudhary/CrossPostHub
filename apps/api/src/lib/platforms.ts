import { PLATFORM_RULES, type Platform } from "@repo/shared/platforms";

import type { PrismaClient } from "../../generated/prisma/client";

const platformOf = (provider: string) =>
  (provider === "x" ? "twitter" : provider) as Platform;

export const offMessage = (provider: string) =>
  `${PLATFORM_RULES[platformOf(provider)].name} is turned off for now`;

export async function disabledProviders(db: PrismaClient) {
  const rows = await db.platformSetting.findMany({
    where: { enabled: false },
    select: { provider: true },
  });
  return rows.map((row) => row.provider);
}

export async function turnedOff(db: PrismaClient, platforms: string[]) {
  const disabled = await disabledProviders(db);
  const found = platforms
    .map((platform) => (platform === "twitter" ? "x" : platform))
    .find((provider) => disabled.includes(provider));
  return found ? offMessage(found) : undefined;
}
