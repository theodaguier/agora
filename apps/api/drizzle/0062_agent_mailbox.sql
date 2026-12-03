ALTER TABLE "agent" ADD COLUMN "mailbox" text;--> statement-breakpoint
ALTER TABLE "agent" ADD CONSTRAINT "agent_mailbox_unique" UNIQUE("mailbox");