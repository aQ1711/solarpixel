-- Field Inspections (additive: one new enum + one new table).
CREATE TYPE "public"."InspectionStatus" AS ENUM ('PLANNED', 'COMPLETED');

CREATE TABLE "public"."inspections" (
    "id" TEXT NOT NULL,
    "ticketCode" TEXT NOT NULL,
    "status" "public"."InspectionStatus" NOT NULL DEFAULT 'PLANNED',
    "customerName" TEXT NOT NULL,
    "siteAddress" TEXT NOT NULL,
    "systemSizeKw" DECIMAL(8,2) NOT NULL,
    "inverterModel" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "installerName" TEXT,
    "checklist" JSONB,
    "readings" JSONB,
    "rating" INTEGER,
    "overallStatus" TEXT,
    "inspectorName" TEXT,
    "notes" TEXT,
    "media" JSONB,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inspections_ticketCode_key" ON "public"."inspections"("ticketCode");
CREATE INDEX "inspections_status_scheduledDate_idx" ON "public"."inspections"("status", "scheduledDate");
