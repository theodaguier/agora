ALTER TABLE "code_session" ADD COLUMN "host_id" text;--> statement-breakpoint
ALTER TABLE "ssh_host" ADD COLUMN "code_sessions" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ssh_host" ADD COLUMN "code_tools" jsonb;