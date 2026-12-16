import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FilterBar } from "@/components/models/filter-bar";
import { LoadMore } from "@/components/models/load-more";
import { ModelGrid } from "@/components/models/model-grid";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { getCategoryBySlug } from "@/server/services/categories";
import { AppError } from "@/server/services/errors";
import { listModels } from "@/server/services/models";

const PAGE_SIZE = 24;

async function loadCategory(slug: string) {
  try {
    return await getCategoryBySlug(getDb(), slug);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return { title: (await loadCategory(slug)).name };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sort?: string }>;
}) {
  const { slug } = await params;
  const { sort: rawSort } = await searchParams;
  const sort = rawSort === "downloads" ? "downloads" : "newest";
  const category = await loadCategory(slug);
  const page = await listModels(getDb(), await getWebActor(), {
    category: category.slug,
    sort,
    limit: PAGE_SIZE,
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-tight">{category.name}</h1>
      <FilterBar action={`/category/${category.slug}`} sort={sort} />
      <ModelGrid
        models={page.items}
        priorityCount={6}
        emptyMessage={`No ${category.name} models yet.`}
      />
      <LoadMore
        endpoint="models"
        params={{ category: category.slug, sort, limit: String(PAGE_SIZE) }}
        initialCursor={page.nextCursor}
      />
    </div>
  );
}
