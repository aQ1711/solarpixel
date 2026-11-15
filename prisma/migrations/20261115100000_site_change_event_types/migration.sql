-- Change requests on approved projects: new timeline event types.
-- ADD VALUE must run in its own transaction before the values are used.
ALTER TYPE "public"."SiteProjectEventType" ADD VALUE IF NOT EXISTS 'CHANGE_REQUESTED';
ALTER TYPE "public"."SiteProjectEventType" ADD VALUE IF NOT EXISTS 'CHANGE_SUBMITTED';
ALTER TYPE "public"."SiteProjectEventType" ADD VALUE IF NOT EXISTS 'CHANGE_REVISION_REQUESTED';
ALTER TYPE "public"."SiteProjectEventType" ADD VALUE IF NOT EXISTS 'CHANGE_APPROVED';
ALTER TYPE "public"."SiteProjectEventType" ADD VALUE IF NOT EXISTS 'CHANGE_REJECTED';
