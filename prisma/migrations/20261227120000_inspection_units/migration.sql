-- Inspection: panel details on the ticket, per-unit inverters and batteries on the submission (additive).
ALTER TABLE "public"."inspections"
  ADD COLUMN "panelBrand" TEXT,
  ADD COLUMN "panelWattageW" INTEGER,
  ADD COLUMN "panelCount" INTEGER,
  ADD COLUMN "inverters" JSONB,
  ADD COLUMN "batteries" JSONB;
