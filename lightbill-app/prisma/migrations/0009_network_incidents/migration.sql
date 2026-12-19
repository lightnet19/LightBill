-- CreateTable
CREATE TABLE "NetworkIncident" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "routerId" TEXT,
    "odcId" TEXT,
    "odpId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "estimatedEnd" DATETIME,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NetworkIncident_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NetworkIncident_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NetworkIncident_odcId_fkey" FOREIGN KEY ("odcId") REFERENCES "Odc" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NetworkIncident_odpId_fkey" FOREIGN KEY ("odpId") REFERENCES "Odp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "NetworkIncident_tenantId_status_idx" ON "NetworkIncident"("tenantId", "status");

