-- Public customer report link token. Backfill existing rows, then enforce.
ALTER TABLE "public"."inspections" ADD COLUMN "reportToken" TEXT;
UPDATE "public"."inspections" SET "reportToken" = md5(random()::text || "id" || clock_timestamp()::text) WHERE "reportToken" IS NULL;
ALTER TABLE "public"."inspections" ALTER COLUMN "reportToken" SET NOT NULL;
CREATE UNIQUE INDEX "inspections_reportToken_key" ON "public"."inspections"("reportToken");
