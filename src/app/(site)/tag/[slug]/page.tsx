import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FilterBar } from "@/components/models/filter-bar";
import { LoadMore } from "@/components/models/load-more";
import { ModelGrid } from "@/components/models/model-grid";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/services/errors";
import { listModels } from "@/server/services/models";
import { getTagBySlug } from "@/server/services/tags";

const PAGE_SIZE = 24;

async function loadTagName(slug: string): Promise<string> {
  try {
    return (await getTagBySlug(getDb(), slug)).name;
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
  return { title: `#${await loadTagName(slug)}` };
}

export default async function TagPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sort?: string }>;
}) {
  const { slug } = await params;
  const { sort: rawSort } = await searchParams;
  const sort = rawSort === "downloads" ? "downloads" : "newest";
  const name = await loadTagName(slug);
  const page = await listModels(getDb(), await getWebActor(), {
    tag: slug,
    sort,
    limit: PAGE_SIZE,
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-tight">#{name}</h1>
      <FilterBar action={`/tag/${slug}`} sort={sort} />
      <ModelGrid models={page.items} priorityCount={6} />
      <LoadMore
        endpoint="models"
        params={{ tag: slug, sort, limit: String(PAGE_SIZE) }}
        initialCursor={page.nextCursor}
      />
    </div>
  );
}
