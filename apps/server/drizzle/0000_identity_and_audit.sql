CREATE TABLE "app_user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"subject" text NOT NULL,
	"display_name" text NOT NULL,
	"email" text,
	"is_app_admin" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "app_user_display_name_length" CHECK (char_length("app_user"."display_name") BETWEEN 1 AND 80),
	CONSTRAINT "app_user_status_check" CHECK ("app_user"."status" IN ('active', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "login_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"binding_hash" "bytea" NOT NULL,
	"state_hash" "bytea" NOT NULL,
	"nonce" text NOT NULL,
	"code_verifier" text NOT NULL,
	"return_path" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "login_attempt_return_path_check" CHECK (char_length("login_attempt"."return_path") BETWEEN 1 AND 512 AND left("login_attempt"."return_path", 1) = '/')
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"user_id" uuid NOT NULL,
	"state" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "session_state_check" CHECK ("session"."state" IN ('active', 'expired', 'revoked')),
	CONSTRAINT "session_ended_at_check" CHECK (("session"."state" = 'active') = ("session"."ended_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "audit_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"actor_id" uuid,
	"server_id" uuid,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"request_id" text NOT NULL,
	"source_address" "inet",
	CONSTRAINT "audit_entry_source_address_check" CHECK ("audit_entry"."source_address" IS NULL OR "audit_entry"."action" LIKE 'auth.%')
);
--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_entry" ADD CONSTRAINT "audit_entry_actor_id_app_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_user_issuer_subject_key" ON "app_user" USING btree ("issuer","subject");--> statement-breakpoint
CREATE INDEX "app_user_created_at_id_idx" ON "app_user" USING btree ("created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "login_attempt_binding_hash_key" ON "login_attempt" USING btree ("binding_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "login_attempt_state_hash_key" ON "login_attempt" USING btree ("state_hash");--> statement-breakpoint
CREATE INDEX "login_attempt_expires_at_idx" ON "login_attempt" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "session_token_hash_key" ON "session" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "session_user_id_active_idx" ON "session" USING btree ("user_id") WHERE "session"."state" = 'active';--> statement-breakpoint
CREATE INDEX "session_ended_at_idx" ON "session" USING btree ("ended_at");--> statement-breakpoint
CREATE INDEX "audit_entry_server_at_id_idx" ON "audit_entry" USING btree ("server_id","at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "audit_entry_at_id_idx" ON "audit_entry" USING btree ("at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "audit_entry_actor_id_idx" ON "audit_entry" USING btree ("actor_id");