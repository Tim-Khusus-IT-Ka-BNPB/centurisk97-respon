-- The Diragukan folder: reports the AI doubts twice and nothing backs up wait there for an officer, out of
-- every list and count. Every column is new or loosened, so the version before still runs on this database.
CREATE TABLE "doubt_stop" (
	"at" timestamp with time zone PRIMARY KEY NOT NULL,
	"released" integer NOT NULL,
	"real" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_doubt" (
	"ticket_number" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"kind" text NOT NULL,
	"hazard_group" text NOT NULL,
	"first_ai" jsonb NOT NULL,
	"second_ai" jsonb NOT NULL,
	"ai_model" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"entered_at" timestamp with time zone,
	"fresh_at" timestamp with time zone,
	"fresh_kinds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"decided_label" text,
	"reason" text,
	"note" text,
	"erased_at" timestamp with time zone,
	CONSTRAINT "report_doubt_state" CHECK (state in ('waiting', 'in', 'stayed', 'cleared', 'released', 'invalid', 'left')),
	CONSTRAINT "report_doubt_kind" CHECK (kind in ('misuse', 'suspect')),
	CONSTRAINT "report_doubt_group" CHECK (hazard_group in ('A', 'B', 'C')),
	CONSTRAINT "report_doubt_reason" CHECK ("report_doubt"."reason" is null or "report_doubt"."reason" in ('reporterCall', 'bpbdCall', 'news', 'photo', 'newData', 'other')),
	CONSTRAINT "report_doubt_entered" CHECK ("report_doubt"."state" not in ('in', 'released', 'invalid', 'left') or "report_doubt"."entered_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "staff_action" DROP CONSTRAINT "staff_action_action";--> statement-breakpoint
ALTER TABLE "ticket_history" DROP CONSTRAINT "ticket_history_event";--> statement-breakpoint
ALTER TABLE "report_draft" ALTER COLUMN "reporter_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "doubted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "report_doubt" ADD CONSTRAINT "report_doubt_ticket_number_ticket_ticket_number_fk" FOREIGN KEY ("ticket_number") REFERENCES "public"."ticket"("ticket_number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "report_doubt_state" ON "report_doubt" USING btree ("state","entered_at");--> statement-breakpoint
CREATE INDEX "ticket_doubted" ON "ticket" USING btree ("ticket_number") WHERE "ticket"."doubted";--> statement-breakpoint
ALTER TABLE "staff_action" ADD CONSTRAINT "staff_action_action" CHECK (action in ('view', 'identityView', 'status', 'reply', 'fieldCheck', 'handlingAction', 'handlingProof', 'take', 'document', 'trackingLink', 'assign', 'doubt'));--> statement-breakpoint
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_event" CHECK (event in ('fieldCheck', 'actions', 'take', 'followUp', 'released', 'commentFigure', 'assigned', 'doubted', 'undoubted'));--> statement-breakpoint
-- "Perlu dicek" is gone: what it held goes to its BPBD's list now, which is when that BPBD's time to answer
-- starts.
INSERT INTO "ticket_history" ("ticket_number", "from_status", "to_status", "actor", "at", "event", "detail")
SELECT t."ticket_number", t."status", t."status", 'system', now(), 'assigned', jsonb_build_object('area', coalesce(
    (SELECT a."name" FROM "place_regency" a JOIN "place_snapshot" s ON s."id" = a."snapshot_id" AND s."active"
      WHERE a."code" = t."assigned_area"),
    (SELECT a."province_name" FROM "place_regency" a JOIN "place_snapshot" s ON s."id" = a."snapshot_id" AND s."active"
      WHERE a."province_code" = t."assigned_area" LIMIT 1),
    t."assigned_area"))
FROM "ticket" t WHERE t."held" AND t."status" NOT IN ('closed', 'invalid');--> statement-breakpoint
UPDATE "ticket" SET "held" = false WHERE "held";--> statement-breakpoint
-- A report's versions stay as they were, but for one change: an undecided report in Diragukan loses its
-- reporter's name, number and words after 90 days, in a transaction that says so.
CREATE FUNCTION report_version_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('respon.erasing', true) = 'on' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
DROP TRIGGER "report_version_append_only" ON "report_version";--> statement-breakpoint
CREATE TRIGGER "report_version_append_only" BEFORE UPDATE OR DELETE ON "report_version" FOR EACH ROW EXECUTE FUNCTION report_version_kept();
