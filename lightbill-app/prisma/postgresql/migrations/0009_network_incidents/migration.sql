-- CreateTable
CREATE TABLE "NetworkIncident" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "routerId" TEXT,
    "odcId" TEXT,
    "odpId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "estimatedEnd" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkIncident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NetworkIncident_tenantId_status_idx" ON "NetworkIncident"("tenantId", "status");

-- AddForeignKey
ALTER TABLE "NetworkIncident" ADD CONSTRAINT "NetworkIncident_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkIncident" ADD CONSTRAINT "NetworkIncident_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkIncident" ADD CONSTRAINT "NetworkIncident_odcId_fkey" FOREIGN KEY ("odcId") REFERENCES "Odc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkIncident" ADD CONSTRAINT "NetworkIncident_odpId_fkey" FOREIGN KEY ("odpId") REFERENCES "Odp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

