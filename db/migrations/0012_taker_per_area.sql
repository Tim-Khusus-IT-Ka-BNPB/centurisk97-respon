-- A taker belongs to the BPBD the report was given to when it was taken: a regency officer's own area,
-- else the report's area now.
ALTER TABLE "report_taker" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "report_taker" DISABLE TRIGGER "report_taker_append_only";--> statement-breakpoint
UPDATE "report_taker" k SET "area" = coalesce(
  (select a."staff_scope_code" from "staff_action" a where a."ticket_number" = k."ticket_number" and a."action" = 'take'
    and a."staff_id" = k."staff_id" and a."staff_scope_level" = 'regency' order by a."id" limit 1),
  (select t."assigned_area" from "ticket" t where t."ticket_number" = k."ticket_number")
);--> statement-breakpoint
ALTER TABLE "report_taker" ENABLE TRIGGER "report_taker_append_only";--> statement-breakpoint
ALTER TABLE "report_taker" ALTER COLUMN "area" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "report_taker" DROP CONSTRAINT "report_taker_pkey";--> statement-breakpoint
ALTER TABLE "report_taker" ADD CONSTRAINT "report_taker_ticket_number_area_pk" PRIMARY KEY("ticket_number","area");
