CREATE TABLE "invite" (
	"id" uuid PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"code_hint" text NOT NULL,
	"created_by" uuid NOT NULL,
	"state" text NOT NULL,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "invite_code_hint_length" CHECK (char_length("invite"."code_hint") = 4),
	CONSTRAINT "invite_state_check" CHECK ("invite"."state" IN ('active', 'exhausted', 'expired', 'revoked')),
	CONSTRAINT "invite_max_uses_check" CHECK ("invite"."max_uses" BETWEEN 1 AND 1000),
	CONSTRAINT "invite_uses_check" CHECK ("invite"."uses" >= 0 AND ("invite"."max_uses" IS NULL OR "invite"."uses" <= "invite"."max_uses")),
	CONSTRAINT "invite_expires_at_check" CHECK ("invite"."expires_at" <= "invite"."created_at" + interval '30 days'),
	CONSTRAINT "invite_ended_at_check" CHECK (("invite"."state" = 'active') = ("invite"."ended_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "membership" (
	"id" uuid PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"state" text NOT NULL,
	"ban_reason" text,
	"joined_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "membership_role_check" CHECK ("membership"."role" IN ('owner', 'admin', 'moderator', 'member')),
	CONSTRAINT "membership_state_check" CHECK ("membership"."state" IN ('active', 'left', 'removed', 'banned')),
	CONSTRAINT "membership_ban_reason_length" CHECK (char_length("membership"."ban_reason") <= 500),
	CONSTRAINT "membership_ban_reason_check" CHECK ("membership"."state" = 'banned' OR "membership"."ban_reason" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "server" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"visibility" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "server_name_length" CHECK (char_length("server"."name") BETWEEN 1 AND 100),
	CONSTRAINT "server_visibility_check" CHECK ("server"."visibility" IN ('public', 'invite_only')),
	CONSTRAINT "server_status_check" CHECK ("server"."status" IN ('active', 'disabled'))
);
--> statement-breakpoint
CREATE TABLE "channel" (
	"id" uuid PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"name" text NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"position" integer NOT NULL,
	"last_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "channel_name_length" CHECK (char_length("channel"."name") BETWEEN 1 AND 80),
	CONSTRAINT "channel_topic_length" CHECK (char_length("channel"."topic") <= 250),
	CONSTRAINT "channel_visibility_check" CHECK ("channel"."visibility" IN ('public', 'private')),
	CONSTRAINT "channel_position_check" CHECK ("channel"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "channel_member" (
	"server_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_by" uuid NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "channel_member_pkey" PRIMARY KEY("channel_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "server" ADD CONSTRAINT "server_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel" ADD CONSTRAINT "channel_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_channel_id_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member" ADD CONSTRAINT "channel_member_added_by_app_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invite_code_hash_key" ON "invite" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "invite_server_id_id_idx" ON "invite" USING btree ("server_id","id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "invite_expires_at_active_idx" ON "invite" USING btree ("expires_at") WHERE "invite"."state" = 'active';--> statement-breakpoint
CREATE INDEX "invite_created_by_idx" ON "invite" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "membership_server_user_key" ON "membership" USING btree ("server_id","user_id");--> statement-breakpoint
CREATE INDEX "membership_user_id_active_idx" ON "membership" USING btree ("user_id") WHERE "membership"."state" = 'active';--> statement-breakpoint
CREATE INDEX "membership_server_state_id_idx" ON "membership" USING btree ("server_id","state","id");--> statement-breakpoint
CREATE INDEX "membership_owner_idx" ON "membership" USING btree ("server_id") WHERE "membership"."role" = 'owner' AND "membership"."state" = 'active';--> statement-breakpoint
CREATE INDEX "server_directory_idx" ON "server" USING btree ("visibility","name","id") WHERE "server"."deleted_at" IS NULL AND "server"."status" = 'active';--> statement-breakpoint
CREATE INDEX "server_created_at_id_idx" ON "server" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "server_created_by_idx" ON "server" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "channel_server_name_key" ON "channel" USING btree ("server_id",lower("name")) WHERE "channel"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "channel_server_position_id_idx" ON "channel" USING btree ("server_id","position","id") WHERE "channel"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "channel_member_server_user_idx" ON "channel_member" USING btree ("server_id","user_id");--> statement-breakpoint
CREATE INDEX "channel_member_user_id_idx" ON "channel_member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "channel_member_added_by_idx" ON "channel_member" USING btree ("added_by");--> statement-breakpoint
ALTER TABLE "audit_entry" ADD CONSTRAINT "audit_entry_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE set null ON UPDATE no action;