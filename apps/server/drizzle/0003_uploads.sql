CREATE TABLE "upload" (
	"id" uuid PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"uploader_id" uuid NOT NULL,
	"message_id" uuid,
	"object_key" text NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"object_deleted_at" timestamp with time zone,
	CONSTRAINT "upload_state_check" CHECK ("upload"."state" IN ('requested', 'uploaded', 'attached', 'expired')),
	CONSTRAINT "upload_message_id_check" CHECK (("upload"."state" = 'attached') = ("upload"."message_id" IS NOT NULL)),
	CONSTRAINT "upload_size_bytes_check" CHECK ("upload"."size_bytes" > 0),
	CONSTRAINT "upload_filename_length" CHECK (char_length("upload"."filename") BETWEEN 1 AND 255)
);
--> statement-breakpoint
ALTER TABLE "upload" ADD CONSTRAINT "upload_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload" ADD CONSTRAINT "upload_channel_id_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload" ADD CONSTRAINT "upload_uploader_id_app_user_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload" ADD CONSTRAINT "upload_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "upload_object_key_key" ON "upload" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "upload_message_id_idx" ON "upload" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "upload_uploader_state_idx" ON "upload" USING btree ("uploader_id","state");--> statement-breakpoint
CREATE INDEX "upload_state_created_at_idx" ON "upload" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "upload_server_id_idx" ON "upload" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "upload_channel_id_idx" ON "upload" USING btree ("channel_id");