-- CreateTable
CREATE TABLE "SiteVisit" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "visitDate" DATE NOT NULL,
    "visitorId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "medium" TEXT,
    "landingPath" TEXT,
    "pages" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportDispatch" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "recipients" TEXT[],
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "propertyId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SiteVisit_propertyId_visitDate_idx" ON "SiteVisit"("propertyId", "visitDate");

-- CreateIndex
CREATE UNIQUE INDEX "SiteVisit_propertyId_visitDate_visitorId_key" ON "SiteVisit"("propertyId", "visitDate", "visitorId");

-- CreateIndex
CREATE INDEX "ReportDispatch_organizationId_propertyId_idx" ON "ReportDispatch"("organizationId", "propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportDispatch_organizationId_kind_period_key" ON "ReportDispatch"("organizationId", "kind", "period");

-- AddForeignKey
ALTER TABLE "SiteVisit" ADD CONSTRAINT "SiteVisit_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDispatch" ADD CONSTRAINT "ReportDispatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDispatch" ADD CONSTRAINT "ReportDispatch_organizationId_propertyId_fkey" FOREIGN KEY ("organizationId", "propertyId") REFERENCES "Property"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
