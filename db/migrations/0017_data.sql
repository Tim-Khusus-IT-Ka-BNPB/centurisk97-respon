CREATE TABLE "report_backing" (
	"report_id" text PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"rules" integer NOT NULL,
	"state" text NOT NULL,
	"result" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_quake" (
	"report_id" text PRIMARY KEY NOT NULL,
	"made_by" text NOT NULL,
	"sure" boolean NOT NULL,
	"quake" jsonb,
	"answer" text,
	"staff_label" text,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "report_quake_made_by" CHECK (made_by in ('reporter', 'rule', 'officer')),
	CONSTRAINT "report_quake_answer" CHECK ("report_quake"."answer" is null or "report_quake"."answer" in ('other', 'unsure')),
	CONSTRAINT "report_quake_staff" CHECK (("report_quake"."made_by" = 'officer') = ("report_quake"."staff_label" is not null))
);
--> statement-breakpoint
CREATE TABLE "signal" (
	"source" text NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"lat" double precision,
	"lon" double precision,
	"areas" jsonb NOT NULL,
	"value" jsonb NOT NULL,
	"version" integer NOT NULL,
	"seq" bigint NOT NULL,
	CONSTRAINT "signal_source_key_pk" PRIMARY KEY("source","key")
);
--> statement-breakpoint
CREATE TABLE "signal_source" (
	"name" text PRIMARY KEY NOT NULL,
	"credit" text NOT NULL,
	"as_of" timestamp with time zone,
	"ok_since" timestamp with time zone,
	"synced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_action" DROP CONSTRAINT "staff_action_action";--> statement-breakpoint
ALTER TABLE "report_backing" ADD CONSTRAINT "report_backing_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_quake" ADD CONSTRAINT "report_quake_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signal_kind_time" ON "signal" USING btree ("kind","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signal_seq" ON "signal" USING btree ("seq");--> statement-breakpoint
ALTER TABLE "staff_action" ADD CONSTRAINT "staff_action_action" CHECK (action in ('view', 'identityView', 'status', 'reply', 'fieldCheck', 'handlingAction', 'handlingProof', 'take', 'document', 'trackingLink', 'assign', 'doubt', 'quake'));