ALTER TABLE "bot_webhook" ADD COLUMN "schedule" text;--> statement-breakpoint
ALTER TABLE "bot_webhook" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "bot_webhook" ADD COLUMN "next_run_at" timestamp;--> statement-breakpoint
CREATE INDEX "bot_webhook_next_run_idx" ON "bot_webhook" USING btree ("next_run_at");