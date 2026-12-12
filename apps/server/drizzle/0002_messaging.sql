CREATE TABLE "channel_event" (
	"server_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"type" text NOT NULL,
	"message_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "channel_event_pkey" PRIMARY KEY("channel_id","seq"),
	CONSTRAINT "channel_event_type_check" CHECK ("channel_event"."type" IN ('messageCreated', 'messageEdited', 'messageDeleted'))
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"server_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"client_key" uuid NOT NULL,
	"body" text,
	"state" text DEFAULT 'live' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "message_state_check" CHECK ("message"."state" IN ('live', 'deleted')),
	CONSTRAINT "message_body_length" CHECK ("message"."state" = 'deleted' OR ("message"."body" IS NOT NULL AND char_length("message"."body") BETWEEN 1 AND 4000)),
	CONSTRAINT "message_state_fields_check" CHECK (("message"."state" = 'deleted') = ("message"."body" IS NULL AND "message"."deleted_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "read_state" (
	"server_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_seq" bigint NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "read_state_pkey" PRIMARY KEY("user_id","channel_id"),
	CONSTRAINT "read_state_last_read_seq_check" CHECK ("read_state"."last_read_seq" >= 0)
);
--> statement-breakpoint
ALTER TABLE "channel_event" ADD CONSTRAINT "channel_event_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_event" ADD CONSTRAINT "channel_event_channel_id_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_event" ADD CONSTRAINT "channel_event_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_event" ADD CONSTRAINT "channel_event_actor_id_app_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_channel_id_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_id_app_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_deleted_by_app_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "read_state" ADD CONSTRAINT "read_state_server_id_server_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."server"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "read_state" ADD CONSTRAINT "read_state_channel_id_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "read_state" ADD CONSTRAINT "read_state_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_event_at_idx" ON "channel_event" USING btree ("at");--> statement-breakpoint
CREATE INDEX "channel_event_server_id_idx" ON "channel_event" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "channel_event_message_id_idx" ON "channel_event" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "channel_event_actor_id_idx" ON "channel_event" USING btree ("actor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "message_channel_seq_key" ON "message" USING btree ("channel_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "message_channel_author_client_key_key" ON "message" USING btree ("channel_id","author_id","client_key");--> statement-breakpoint
CREATE INDEX "message_server_id_idx" ON "message" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "message_author_id_idx" ON "message" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "message_deleted_by_idx" ON "message" USING btree ("deleted_by");--> statement-breakpoint
CREATE INDEX "read_state_server_id_idx" ON "read_state" USING btree ("server_id");--> statement-breakpoint
CREATE INDEX "read_state_channel_id_idx" ON "read_state" USING btree ("channel_id");