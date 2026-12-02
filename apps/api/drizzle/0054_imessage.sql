CREATE TABLE "imessage_link" (
	"user_id" text PRIMARY KEY NOT NULL,
	"handle" text,
	"code_hash" text,
	"code_expires_at" timestamp,
	"chat_guid" text,
	"agent_id" text,
	"conversation_id" text,
	"linked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "imessage_link_handle_unique" UNIQUE("handle"),
	CONSTRAINT "imessage_link_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
ALTER TABLE "imessage_link" ADD CONSTRAINT "imessage_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imessage_link" ADD CONSTRAINT "imessage_link_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imessage_link" ADD CONSTRAINT "imessage_link_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE set null ON UPDATE no action;