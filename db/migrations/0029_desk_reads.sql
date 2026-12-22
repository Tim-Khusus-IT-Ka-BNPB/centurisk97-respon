-- What a report's answers tell, kept beside them, so the desk counts, lists and groups thousands of reports without
-- opening each one's answers. In one statement, as it writes the table anew: some seconds for 100,000 reports, a
-- blink for the few there are now. The version before this one never names these columns, so it goes on working.
ALTER TABLE "report_version"
  ADD COLUMN "victims" boolean GENERATED ALWAYS AS (coalesce(fields #>> '{victims,value}' = 'yes', false) and not (coalesce(fields #>> '{dead,state}', '') in ('value', 'none') or coalesce(fields #>> '{missing,state}', '') in ('value', 'none') or coalesce(fields #>> '{injured,state}', '') in ('value', 'none')) or fields @? '$.dead.value ? (@ > 0)' or fields @? '$.missing.value ? (@ > 0)' or fields @? '$.injured.value ? (@ > 0)') STORED NOT NULL,
  ADD COLUMN "displaced" boolean GENERATED ALWAYS AS (fields @? '$.displacedPeople.value ? (@ > 0)') STORED NOT NULL,
  ADD COLUMN "houses" boolean GENERATED ALWAYS AS (fields @? '$.housesHeavy.value ? (@ > 0)' or fields @? '$.housesModerate.value ? (@ > 0)' or fields @? '$.housesLight.value ? (@ > 0)') STORED NOT NULL,
  ADD COLUMN "point" jsonb GENERATED ALWAYS AS (case when fields #>> '{place,state}' = 'value' then fields #> '{place,value,point}' end) STORED,
  ADD COLUMN "event_time" jsonb GENERATED ALWAYS AS (case when fields #>> '{eventTime,state}' = 'value' then fields #> '{eventTime,value}' end) STORED;--> statement-breakpoint
CREATE INDEX "offline_send_ticket" ON "offline_send" USING btree ("ticket_number");--> statement-breakpoint
CREATE INDEX "report_version_told" ON "report_version" USING btree ("report_id","version","victims","displaced","houses");--> statement-breakpoint
CREATE INDEX "ticket_province" ON "ticket" USING btree (left("assigned_area", 2));--> statement-breakpoint
CREATE INDEX "ticket_history_follow_up" ON "ticket_history" USING btree ("ticket_number","at") WHERE "ticket_history"."event" = 'followUp';