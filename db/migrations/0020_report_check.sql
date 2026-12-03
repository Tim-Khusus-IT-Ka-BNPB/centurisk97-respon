ALTER TABLE "ticket" ADD COLUMN "triage_base" integer DEFAULT 40 NOT NULL;--> statement-breakpoint
UPDATE "ticket" SET "triage_base" = "triage_score";--> statement-breakpoint
DELETE FROM "report_backing";