-- Strikes against a device or a signed-in number for messages refused as misuse, and the chat blocks they lead to.
CREATE TABLE "chat_block" (
	"id" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"subject_key" text NOT NULL,
	"number_key" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"blocked_by" text,
	"lifted_at" timestamp with time zone,
	"lifted_by" text,
	CONSTRAINT "chat_block_subject_kind" CHECK (subject in ('device', 'number')),
	CONSTRAINT "chat_block_span" CHECK ("chat_block"."ends_at" > "chat_block"."starts_at"),
	CONSTRAINT "chat_block_lifted" CHECK (("chat_block"."lifted_at" is null) = ("chat_block"."lifted_by" is null))
);
--> statement-breakpoint
CREATE TABLE "strike" (
	"id" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"subject_key" text NOT NULL,
	"number_key" text NOT NULL,
	"reason" text NOT NULL,
	"text_masked" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "strike_subject_kind" CHECK (subject in ('device', 'number')),
	CONSTRAINT "strike_reason" CHECK (reason in ('dataRequest', 'offTopic', 'steering'))
);
--> statement-breakpoint
CREATE INDEX "chat_block_subject" ON "chat_block" USING btree ("subject","subject_key","starts_at");--> statement-breakpoint
CREATE INDEX "chat_block_ends" ON "chat_block" USING btree ("ends_at");--> statement-breakpoint
CREATE INDEX "strike_subject" ON "strike" USING btree ("subject","subject_key","at");--> statement-breakpoint
CREATE INDEX "strike_number" ON "strike" USING btree ("number_key","at");