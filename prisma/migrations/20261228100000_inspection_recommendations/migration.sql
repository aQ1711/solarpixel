-- Super Admin recommendations shown on the customer report: [{ category, title, detail }]
ALTER TABLE "public"."inspections" ADD COLUMN "recommendations" JSONB;
