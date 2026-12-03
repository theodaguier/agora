CREATE TABLE "agent_mail" (
	"id" text PRIMARY KEY NOT NULL,
	"agent_id" text NOT NULL,
	"email_id" text NOT NULL,
	"sender" text NOT NULL,
	"sender_name" text,
	"subject" text NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verified" boolean NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_mail_sender" (
	"agent_id" text NOT NULL,
	"address" text NOT NULL,
	"added_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "agent_mail_sender_agent_id_address_pk" PRIMARY KEY("agent_id","address")
);
--> statement-breakpoint
ALTER TABLE "agent_mail" ADD CONSTRAINT "agent_mail_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mail" ADD CONSTRAINT "agent_mail_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mail_sender" ADD CONSTRAINT "agent_mail_sender_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mail_sender" ADD CONSTRAINT "agent_mail_sender_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_mail_email_unique" ON "agent_mail" USING btree ("agent_id","email_id");--> statement-breakpoint
CREATE INDEX "agent_mail_agent_idx" ON "agent_mail" USING btree ("agent_id","status");