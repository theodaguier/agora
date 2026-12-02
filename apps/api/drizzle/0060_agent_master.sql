ALTER TABLE "agent" ADD COLUMN "master" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "agent" SET "master" = true WHERE "id" = (SELECT "id" FROM "agent" WHERE NOT "onboarding" ORDER BY "created_at" LIMIT 1);--> statement-breakpoint
CREATE UNIQUE INDEX "agent_master_unique" ON "agent" USING btree ("master") WHERE "agent"."master";
