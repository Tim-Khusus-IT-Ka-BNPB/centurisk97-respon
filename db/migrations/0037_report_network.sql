ALTER TABLE "report" ADD COLUMN "network" text;--> statement-breakpoint
CREATE INDEX "report_network" ON "report" USING btree ("sent_at") WHERE "report"."network" is not null;