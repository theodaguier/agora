ALTER TABLE "vault_request" ALTER COLUMN "agent_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "vault_request" ADD COLUMN "code_session_id" text;--> statement-breakpoint
ALTER TABLE "vault_request" ADD CONSTRAINT "vault_request_code_session_id_code_session_id_fk" FOREIGN KEY ("code_session_id") REFERENCES "public"."code_session"("id") ON DELETE set null ON UPDATE no action;