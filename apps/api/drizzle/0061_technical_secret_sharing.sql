ALTER TABLE "technical_secret" ADD COLUMN "shared_with" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "technical_secret" ADD COLUMN "value" text;