CREATE TABLE "app_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "app_setting_key_check" CHECK ("app_setting"."key" IN ('server_creation'))
);
--> statement-breakpoint
ALTER TABLE "audit_entry" ADD COLUMN "channel_id" uuid;--> statement-breakpoint
ALTER TABLE "app_setting" ADD CONSTRAINT "app_setting_updated_by_app_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Backfill (ADR-021 item 1): entries about a channel, message or upload learn their channel.
UPDATE "audit_entry" SET "channel_id" = "target_id" WHERE "target_type" = 'channel';--> statement-breakpoint
UPDATE "audit_entry" SET "channel_id" = "message"."channel_id" FROM "message" WHERE "audit_entry"."target_type" = 'message' AND "message"."id" = "audit_entry"."target_id";--> statement-breakpoint
UPDATE "audit_entry" SET "channel_id" = "upload"."channel_id" FROM "upload" WHERE "audit_entry"."target_type" = 'upload' AND "upload"."id" = "audit_entry"."target_id";
