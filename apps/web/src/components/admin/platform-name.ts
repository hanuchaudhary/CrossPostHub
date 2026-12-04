import { PLATFORM_RULES, type Platform } from "@repo/shared/platforms";

export const platformName = (provider: string | null) =>
  PLATFORM_RULES[(provider === "x" ? "twitter" : provider) as Platform]?.name ??
  "Unknown";
