ALTER TABLE "Post" ADD COLUMN "error" TEXT;
CREATE TABLE "PlatformSetting" (
    "provider" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL
);
