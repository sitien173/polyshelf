import type { Metadata } from "next";
import { headers } from "next/headers";
import { FilterBar } from "@/components/models/filter-bar";
import { LoadMore } from "@/components/models/load-more";
import { ModelGrid } from "@/components/models/model-grid";
import { SearchBox } from "@/components/site/search-box";
import { getWebActor } from "@/server/auth/actor";
import { hashIp } from "@/server/auth/ip";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { AppError } from "@/server/services/errors";
import { listModels } from "@/server/services/models";
import { searchModels } from "@/server/services/search";
import { listTags } from "@/server/services/tags";

const PAGE_SIZE = 24;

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
  let items: Awaited<ReturnType<typeof listModels>>["items"] = [];
  let nextCursor: string | null = null;
  let limited = false;
  const params: Record<string, string> = {};
  if (category) params.category = category;

  if (q) {
    try {
      if (!actor) checkRateLimit("search_anon", hashIp(await headers()));
      const result = await searchModels(db, actor, {
        q,
        category,
        tags: tag ? [tag] : undefined,
        limit: PAGE_SIZE,
      });
      mode = result.mode;
      items = result.items;
      nextCursor = result.nextCursor;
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
        <ModelGrid
          models={items}
          priorityCount={6}
          emptyMessage={q ? `No models match "${q}".` : "No models found."}
        />
      )}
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
