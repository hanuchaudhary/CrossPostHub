CREATE TABLE "PostingSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "minute" INTEGER NOT NULL,
    "timeZone" TEXT NOT NULL,
    CONSTRAINT "PostingSlot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PostingSlot_userId_weekday_minute_key" ON "PostingSlot"("userId", "weekday", "minute");
