-- CreateTable
CREATE TABLE "MachineJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "printerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "orderId" TEXT,
    "orderItemId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PREPARING',
    "fileKey" TEXT,
    "plate" INTEGER NOT NULL DEFAULT 1,
    "printSeconds" INTEGER,
    "grams" REAL,
    "filaments" TEXT NOT NULL DEFAULT '[]',
    "amsMapping" TEXT,
    "startAfter" DATETIME,
    "error" TEXT,
    "askedAt" DATETIME,
    "approvedAt" DATETIME,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "MachineJob_status_idx" ON "MachineJob"("status");

-- CreateIndex
CREATE INDEX "MachineJob_orderItemId_idx" ON "MachineJob"("orderItemId");
