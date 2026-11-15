-- Change requests on approved projects (additive: new enum + two new tables).
CREATE TYPE "public"."SiteChangeStatus" AS ENUM ('REQUESTED', 'SUBMITTED', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED');

CREATE TABLE "public"."site_project_changes" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "public"."SiteChangeStatus" NOT NULL DEFAULT 'REQUESTED',
    "description" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "requestedByLabel" TEXT NOT NULL,
    "proposedLabourFeePKR" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "labourFeePKR" DECIMAL(12,2),
    "approvedMaterialsDeltaPKR" DECIMAL(14,2),
    "payoutDeltaPKR" DECIMAL(14,2),
    "customerExtraPKR" DECIMAL(14,2),
    "customerAgreed" BOOLEAN NOT NULL DEFAULT false,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "site_project_changes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."site_project_change_lines" (
    "id" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "itemGroup" TEXT,
    "itemCode" TEXT,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "proposedUnitPricePKR" DECIMAL(12,2) NOT NULL,
    "approvedQuantity" DECIMAL(10,2),
    "approvedUnitPricePKR" DECIMAL(12,2),
    CONSTRAINT "site_project_change_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "site_project_changes_projectId_number_key" ON "public"."site_project_changes"("projectId", "number");
CREATE INDEX "site_project_changes_projectId_status_idx" ON "public"."site_project_changes"("projectId", "status");
CREATE INDEX "site_project_change_lines_changeId_idx" ON "public"."site_project_change_lines"("changeId");

ALTER TABLE "public"."site_project_changes" ADD CONSTRAINT "site_project_changes_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."site_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."site_project_change_lines" ADD CONSTRAINT "site_project_change_lines_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "public"."site_project_changes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
