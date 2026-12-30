-- CreateTable
CREATE TABLE "PrintPage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "salt" TEXT,
    "hash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "maxPrints" INTEGER,
    "maxPerMonth" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "PrintPage_slug_key" ON "PrintPage"("slug");

-- AlterTable
ALTER TABLE "MachineJob" ADD COLUMN "pageId" TEXT;

-- CreateIndex
CREATE INDEX "MachineJob_pageId_idx" ON "MachineJob"("pageId");

-- Luca's page (briefly on its own at /luca) becomes the first print page, keeping its password and prints.
INSERT INTO "PrintPage" ("id", "slug", "name", "salt", "hash", "updatedAt")
SELECT 'luca', 'luca', 'Luca',
  (SELECT json_extract("value", '$.salt') FROM "Setting" WHERE "key" = 'luca-page'),
  (SELECT json_extract("value", '$.hash') FROM "Setting" WHERE "key" = 'luca-page'),
  CURRENT_TIMESTAMP;
INSERT INTO "Setting" ("key", "value", "updatedAt")
SELECT 'makerworld-login', json_object('token', json_extract("value", '$.makerworldToken'), 'savedAt', json_extract("value", '$.tokenSavedAt')), CURRENT_TIMESTAMP
FROM "Setting" WHERE "key" = 'luca-page' AND json_extract("value", '$.makerworldToken') IS NOT NULL;
DELETE FROM "Setting" WHERE "key" = 'luca-page';
UPDATE "MachineJob" SET "source" = 'page', "pageId" = 'luca' WHERE "source" = 'luca';
