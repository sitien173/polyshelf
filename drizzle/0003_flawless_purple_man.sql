CREATE TYPE "public"."kit_zip_status" AS ENUM('building', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "kit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"owner_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"cover_model_id" uuid,
	"visibility" "model_visibility" DEFAULT 'public' NOT NULL,
	"zip_status" "kit_zip_status" DEFAULT 'building' NOT NULL,
	"zip_key" text,
	"zip_hash" text,
	"zip_size_bytes" bigint,
	"zip_sha256" text,
	"zip_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "kit_slug_unique" UNIQUE("slug"),
	CONSTRAINT "kit_id_owner_uq" UNIQUE("id","owner_id")
);
--> statement-breakpoint
CREATE TABLE "kit_download_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kit_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"api_key_id" text,
	"channel" "download_channel" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kit_model" (
	"kit_id" uuid NOT NULL,
	"model_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "kit_model_kit_id_model_id_pk" PRIMARY KEY("kit_id","model_id"),
	CONSTRAINT "kit_model_kit_position_uq" UNIQUE("kit_id","position") DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
ALTER TABLE "model" ADD CONSTRAINT "model_id_owner_uq" UNIQUE("id","owner_id");--> statement-breakpoint
ALTER TABLE "kit" ADD CONSTRAINT "kit_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kit" ADD CONSTRAINT "kit_cover_model_id_model_id_fk" FOREIGN KEY ("cover_model_id") REFERENCES "public"."model"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kit_download_event" ADD CONSTRAINT "kit_download_event_kit_id_kit_id_fk" FOREIGN KEY ("kit_id") REFERENCES "public"."kit"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kit_download_event" ADD CONSTRAINT "kit_download_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kit_model" ADD CONSTRAINT "kit_model_kit_id_owner_id_kit_id_owner_id_fk" FOREIGN KEY ("kit_id","owner_id") REFERENCES "public"."kit"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kit_model" ADD CONSTRAINT "kit_model_model_id_owner_id_model_id_owner_id_fk" FOREIGN KEY ("model_id","owner_id") REFERENCES "public"."model"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kit_visibility_created_idx" ON "kit" USING btree ("visibility","created_at") WHERE "kit"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "kit_owner_idx" ON "kit" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "kit_download_event_kit_idx" ON "kit_download_event" USING btree ("kit_id");--> statement-breakpoint
CREATE INDEX "kit_model_model_idx" ON "kit_model" USING btree ("model_id");