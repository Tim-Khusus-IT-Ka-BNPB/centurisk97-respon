CREATE TABLE "warning_queue" (
	"device" text NOT NULL,
	"regency_code" text NOT NULL,
	"hazard" text NOT NULL,
	"date" date NOT NULL,
	"level" integer NOT NULL,
	"regency_name" text NOT NULL,
	"endpoint" text NOT NULL,
	"queued_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "warning_queue_device_regency_code_hazard_pk" PRIMARY KEY("device","regency_code","hazard"),
	CONSTRAINT "warning_queue_level" CHECK ("warning_queue"."level" between 1 and 3)
);
--> statement-breakpoint
ALTER TABLE "warning_daily" ADD COLUMN "date" date;--> statement-breakpoint
ALTER TABLE "warning_daily" ADD COLUMN "level" integer;--> statement-breakpoint
CREATE INDEX "warning_queue_due" ON "warning_queue" USING btree ("level","due_at");