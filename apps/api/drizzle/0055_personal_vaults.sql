ALTER TABLE "vault" ADD COLUMN "excluded_agent_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "vault_item" ADD COLUMN "shared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Shared vaults are gone: each of their items moves to the personal vault of the person who created it
-- (else the vault's creator, else one of its members), marked shared with the organization.
CREATE TEMP TABLE "vault_item_owner" AS
  SELECT i."id" AS "item_id",
    COALESCE(
      (SELECT u."id" FROM "user" u WHERE u."id" = i."created_by"),
      (SELECT u."id" FROM "user" u WHERE u."id" = v."created_by"),
      (SELECT m."user_id" FROM "vault_member" m WHERE m."vault_id" = v."id" ORDER BY m."user_id" LIMIT 1)
    ) AS "owner_id"
  FROM "vault_item" i JOIN "vault" v ON v."id" = i."vault_id"
  WHERE v."kind" = 'shared';--> statement-breakpoint
INSERT INTO "vault" ("id", "name", "kind", "owner_id", "created_by")
  SELECT gen_random_uuid()::text, 'Personnel', 'personal', o."owner_id", o."owner_id"
  FROM (SELECT DISTINCT "owner_id" FROM "vault_item_owner" WHERE "owner_id" IS NOT NULL) o
  WHERE NOT EXISTS (SELECT 1 FROM "vault" p WHERE p."owner_id" = o."owner_id");--> statement-breakpoint
UPDATE "vault_item" i SET "vault_id" = p."id", "shared" = true
  FROM "vault_item_owner" o, "vault" p
  WHERE o."item_id" = i."id" AND p."owner_id" = o."owner_id";--> statement-breakpoint
DROP TABLE "vault_item_owner";--> statement-breakpoint
DELETE FROM "vault" WHERE "kind" = 'shared';--> statement-breakpoint
DROP TABLE "vault_agent" CASCADE;--> statement-breakpoint
DROP TABLE "vault_member" CASCADE;
