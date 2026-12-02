CREATE TABLE "technical_secret" (
	"key" text PRIMARY KEY NOT NULL,
	"owner_id" text,
	"shared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "technical_secret" ADD CONSTRAINT "technical_secret_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;