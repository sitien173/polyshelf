import type { Metadata } from "next";
import { headers } from "next/headers";
import { CollectionCard } from "@/components/collections/collection-card";
import { KitCard } from "@/components/kits/kit-card";
import { FilterBar } from "@/components/models/filter-bar";
import { LoadMore } from "@/components/models/load-more";
import { ModelCard } from "@/components/models/model-card";
import { GRID_CLASS, ModelGrid } from "@/components/models/model-grid";
import { HighlightedText } from "@/components/search/highlighted-text";
import { SearchBox } from "@/components/site/search-box";
import { getWebActor } from "@/server/auth/actor";
import { hashIp } from "@/server/auth/ip";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { searchCollections } from "@/server/services/collections";
import { AppError } from "@/server/services/errors";
import { searchKits } from "@/server/services/kits";
import { listModels } from "@/server/services/models";
import { searchModels } from "@/server/services/search";
import type { Highlighted } from "@/server/services/search-query";
import { listTags } from "@/server/services/tags";
import { getStorage } from "@/server/storage/s3";

const PAGE_SIZE = 24;
const SECTION_SIZE = 6;

export const metadata: Metadata = { title: "Search" };

type Params = { q?: string; category?: string; tag?: string; sort?: string };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const raw = await searchParams;
  const q = (raw.q ?? "").trim().slice(0, 200);
  const category = raw.category || undefined;
  const tag = raw.tag || undefined;
  const sort = raw.sort === "downloads" ? "downloads" : "newest";
  const db = getDb();
  const actor = await getWebActor();

  const [categories, tags] = await Promise.all([
    listCategories(db),
    listTags(db, { limit: 100 }),
  ]);

  let mode: "hybrid" | "lexical" | "browse" = "browse";
  let items: (Awaited<ReturnType<typeof listModels>>["items"][number] &
    Partial<Highlighted>)[] = [];
  let kits: Awaited<ReturnType<typeof searchKits>>["items"] = [];
  let collections: Awaited<ReturnType<typeof searchCollections>>["items"] = [];
  let nextCursor: string | null = null;
  let limited = false;
  const params: Record<string, string> = {};
  if (category) params.category = category;

  if (q) {
    try {
      if (!actor) checkRateLimit("search_anon", hashIp(await headers()));
      const [result, kitPage, collectionPage] = await Promise.all([
        searchModels(db, actor, {
          q,
          category,
          tags: tag ? [tag] : undefined,
          limit: PAGE_SIZE,
        }),
        searchKits(db, getStorage(), actor, { q, limit: SECTION_SIZE }),
        searchCollections(db, getStorage(), actor, {
          q,
          limit: SECTION_SIZE,
        }),
      ]);
      mode = result.mode;
      items = result.items;
      nextCursor = result.nextCursor;
      kits = kitPage.items;
      collections = collectionPage.items;
    } catch (error) {
      if (error instanceof AppError && error.code === "rate_limited") {
        limited = true;
      } else throw error;
    }
    params.q = q;
    if (tag) params.tags = tag;
  } else {
    const result = await listModels(db, actor, {
      category,
      tag,
      sort,
      limit: PAGE_SIZE,
    });
    items = result.items;
    nextCursor = result.nextCursor;
    params.sort = sort;
    if (tag) params.tag = tag;
  }

  return (
    <div className="flex flex-col gap-6" data-mode={mode}>
      <h1 className="text-3xl font-semibold tracking-tight">
        {q ? `Results for "${q}"` : "Search"}
      </h1>
      <SearchBox defaultValue={q} className="max-w-2xl sm:hidden" />
      <FilterBar
        action="/search"
        q={q || undefined}
        categories={categories.map((c) => ({ value: c.slug, label: c.name }))}
        tags={tags.map((t) => ({ value: t.slug, label: t.name }))}
        category={category}
        tag={tag}
        sort={sort}
        sortLocked={!!q}
      />
      {limited ? (
        <p role="alert" className="text-muted-foreground">
          Too many searches. Try again in a minute.
        </p>
      ) : (
        <section
          aria-labelledby={q ? "models-heading" : undefined}
          className="flex flex-col gap-3"
        >
          {q ? (
            <h2 id="models-heading" className="text-lg font-semibold">
              Models
            </h2>
          ) : null}
          {q && items.length > 0 ? (
            <ul className={GRID_CLASS}>
              {items.map((item, index) => (
                <li key={item.id} className="flex flex-col gap-1.5">
                  <ModelCard model={item} priority={index < 6} />
                  {item.snippet ? (
                    <HighlightedText
                      text={item.snippet}
                      ranges={item.highlights ?? []}
                      className="px-1 text-xs text-muted-foreground"
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <ModelGrid
              models={items}
              priorityCount={6}
              emptyMessage={q ? `No models match "${q}".` : "No models found."}
            />
          )}
        </section>
      )}
      {kits.length > 0 ? (
        <section aria-labelledby="kits-heading" className="flex flex-col gap-3">
          <h2 id="kits-heading" className="text-lg font-semibold">
            Kits
          </h2>
          <ul className={GRID_CLASS}>
            {kits.map((kit) => (
              <li key={kit.id}>
                <KitCard
                  kit={kit}
                  snippet={
                    kit.snippet
                      ? { text: kit.snippet, ranges: kit.highlights }
                      : null
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {collections.length > 0 ? (
        <section
          aria-labelledby="collections-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="collections-heading" className="text-lg font-semibold">
            Collections
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {collections.map((collection) => (
              <li key={collection.id}>
                <CollectionCard
                  collection={collection}
                  snippet={
                    collection.snippet
                      ? {
                          text: collection.snippet,
                          ranges: collection.highlights,
                        }
                      : null
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {limited ? null : (
        <LoadMore
          key={JSON.stringify(params)}
          endpoint={q ? "search" : "models"}
          params={{ ...params, ...(q ? {} : { limit: String(PAGE_SIZE) }) }}
          initialCursor={nextCursor}
        />
      )}
    </div>
  );
}
