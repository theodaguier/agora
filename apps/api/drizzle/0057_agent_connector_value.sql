CREATE TABLE "agent_connector_value" (
	"agent_id" text NOT NULL,
	"server" text NOT NULL,
	"variable" text NOT NULL,
	"secret" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "agent_connector_value_agent_id_server_variable_pk" PRIMARY KEY("agent_id","server","variable")
);
--> statement-breakpoint
ALTER TABLE "agent_connector_value" ADD CONSTRAINT "agent_connector_value_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE cascade ON UPDATE no action;