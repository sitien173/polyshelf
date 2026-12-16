DROP INDEX "model_file_model_kind_uq";--> statement-breakpoint
ALTER TABLE "model_media" ADD COLUMN "size_bytes" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "model_file_model_kind_uq" ON "model_file" USING btree ("model_id","kind") WHERE "model_file"."status" = 'ready';