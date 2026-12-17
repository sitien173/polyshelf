CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE TEXT SEARCH CONFIGURATION public.polyshelf_simple (COPY = pg_catalog.simple);--> statement-breakpoint
ALTER TEXT SEARCH CONFIGURATION public.polyshelf_simple ALTER MAPPING FOR asciiword, word, numword, asciihword, hword, numhword, hword_asciipart, hword_part, hword_numpart WITH public.unaccent, pg_catalog.simple;--> statement-breakpoint
-- unaccent() is only STABLE. This wrapper pins the dictionary, so an index can use it.
CREATE FUNCTION public.polyshelf_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;--> statement-breakpoint
DROP INDEX "model_title_trgm_idx";--> statement-breakpoint
ALTER TABLE "model" drop column "search_tsv";--> statement-breakpoint
ALTER TABLE "model" ADD COLUMN "search_tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('polyshelf_simple', coalesce(title, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(tags_text, '')), 'B') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C') || setweight(to_tsvector('polyshelf_simple', coalesce(prompt, '')), 'D')) STORED;--> statement-breakpoint
ALTER TABLE "collection" ADD COLUMN "search_tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('polyshelf_simple', coalesce(name, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C')) STORED;--> statement-breakpoint
ALTER TABLE "kit" ADD COLUMN "member_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "kit" ADD COLUMN "search_tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('polyshelf_simple', coalesce(title, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(member_text, '')), 'B') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "model_search_tsv_idx" ON "model" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "collection_search_tsv_idx" ON "collection" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "kit_search_tsv_idx" ON "kit" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "model_tags_trgm_idx" ON "model" USING gin (polyshelf_unaccent("tags_text") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "model_description_trgm_idx" ON "model" USING gin (polyshelf_unaccent("description") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "model_title_trgm_idx" ON "model" USING gin (polyshelf_unaccent("title") gin_trgm_ops);--> statement-breakpoint
-- Fill member_text for the kits that exist. Only members that every visitor sees count.
UPDATE "kit" SET "member_text" = coalesce((select string_agg(m.title, ' ' order by km.position) from "kit_model" km inner join "model" m on m.id = km.model_id where km.kit_id = "kit".id and m.deleted_at is null and m.status = 'ready' and m.visibility = 'public'), '');
