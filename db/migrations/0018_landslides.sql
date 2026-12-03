ALTER TABLE "report" ADD COLUMN "alarm" text;--> statement-breakpoint
CREATE INDEX "report_alarm" ON "report" USING btree ("sent_at") WHERE "report"."alarm" is not null;--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_alarm_why" CHECK (alarm in ('lifeAtRisk', 'signs', 'gps', 'phones'));