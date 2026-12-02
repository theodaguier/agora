CREATE TABLE "routine_link" (
	"profile" text NOT NULL,
	"job_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "routine_link_profile_job_id_pk" PRIMARY KEY("profile","job_id")
);
--> statement-breakpoint
CREATE TABLE "vault_grant" (
	"vault_item_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vault_grant_vault_item_id_agent_id_user_id_pk" PRIMARY KEY("vault_item_id","agent_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "vault_item" ADD COLUMN "shared_with" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "routine_link" ADD CONSTRAINT "routine_link_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routine_link" ADD CONSTRAINT "routine_link_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routine_link" ADD CONSTRAINT "routine_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_vault_item_id_vault_item_id_fk" FOREIGN KEY ("vault_item_id") REFERENCES "public"."vault_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_grant" ADD CONSTRAINT "vault_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "routine_link_job_idx" ON "routine_link" USING btree ("job_id");