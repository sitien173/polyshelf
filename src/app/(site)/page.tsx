import Link from "next/link";
import { CategorySection } from "@/components/browse/category-section";
import { TagCloud } from "@/components/browse/tag-cloud";
import { LoadMore } from "@/components/models/load-more";
import { ModelGrid } from "@/components/models/model-grid";
import { SearchBox } from "@/components/site/search-box";
import { cn } from "@/lib/utils";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { listModels } from "@/server/services/models";
import { listTags } from "@/server/services/tags";

const PAGE_SIZE = 12;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ explore?: string }>;
}) {
  const { explore } = await searchParams;
  const sort = explore === "featured" ? "downloads" : "newest";
  const db = getDb();
  const actor = await getWebActor();
  const [popular, page, categories, tags] = await Promise.all([
    listTags(db, { limit: 8 }),
    listModels(db, actor, { sort, limit: PAGE_SIZE }),
    listCategories(db),
    listTags(db, { limit: 40 }),
  ]);

  return (
    <div className="flex flex-col gap-14">
      <section className="flex flex-col items-center gap-6 py-10 text-center">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          <span className="sr-only">Model Library: </span>Find the 3D model you
          need
        </h1>
        <p className="max-w-xl text-muted-foreground">
          Search the library by what a model looks like, then download it.
        </p>
        <SearchBox size="lg" className="max-w-2xl" />
        {popular.length > 0 ? (
          <div className="flex flex-col items-center gap-2">
            <h2 className="text-sm text-muted-foreground">Popular now</h2>
            <TagCloud
              tags={popular}
              showCount={false}
              label="Popular now"
              className="justify-center"
            />
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="explore-heading"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="explore-heading" className="text-xl font-semibold">
            Explore
          </h2>
          <nav aria-label="Explore order" className="flex gap-1 text-sm">
            {(
              [
                ["Newest", "/"],
                ["Featured", "/?explore=featured"],
              ] as const
            ).map(([label, href]) => {
              const active = (label === "Featured") === (sort === "downloads");
              return (
                <Link
                  key={label}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 outline-none transition-colors duration-150 ease-out focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
        <ModelGrid
          models={page.items}
          priorityCount={6}
          emptyMessage="No models yet."
        />
        <LoadMore
          endpoint="models"
          params={{ sort, limit: String(PAGE_SIZE) }}
          initialCursor={page.nextCursor}
        />
      </section>

      <section
        aria-labelledby="categories-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="categories-heading" className="text-xl font-semibold">
          Browse by Category
        </h2>
        <CategorySection categories={categories} />
      </section>

      {tags.length > 0 ? (
        <section aria-labelledby="tags-heading" className="flex flex-col gap-4">
          <h2 id="tags-heading" className="text-xl font-semibold">
            Browse by Tag
          </h2>
          <TagCloud tags={tags} label="All tags" />
        </section>
      ) : null}
    </div>
  );
}
