import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import {
  CollectionForm,
  RemoveFromCollection,
} from "@/components/collections/collection-form";
import { Badge } from "@/components/ui/badge";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { getCollection } from "@/server/services/collections";
import { AppError } from "@/server/services/errors";
import { getStorage } from "@/server/storage/s3";

const PAGE_SIZE = 24;

const load = cache(async (id: string, cursor: string | undefined) => {
  const actor = await getWebActor();
  try {
    const collection = await getCollection(getDb(), getStorage(), actor, id, {
      cursor,
      limit: PAGE_SIZE,
    });
    return { actor, collection };
  } catch (error) {
    // A private collection of another user is also not found.
    if (
      error instanceof AppError &&
      (error.code === "not_found" ||
        (error.code === "invalid_input" && cursor !== undefined))
    ) {
      notFound();
    }
    throw error;
  }
});

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cursor?: string }>;
}): Promise<Metadata> {
  const { collection } = await load(
    (await params).id,
    (await searchParams).cursor,
  );
  return { title: collection.name };
}

export default async function CollectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { actor, collection } = await load(
    (await params).id,
    (await searchParams).cursor,
  );
  // The form is a hint. The service checks the owner on every change.
  const canEdit =
    !!actor && (actor.userId === collection.ownerId || actor.role === "admin");

  return (
    <div className="flex flex-col gap-8 pb-12">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{collection.owner.name}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">
            {collection.name}
          </h1>
          {collection.visibility !== "public" ? (
            <Badge variant="secondary">{collection.visibility}</Badge>
          ) : null}
        </div>
        {collection.description ? (
          <p className="max-w-2xl text-sm leading-relaxed whitespace-pre-wrap">
            {collection.description}
          </p>
        ) : null}
      </div>
      {collection.members.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This collection is empty.
        </p>
      ) : (
        <ul
          aria-label="Collection models"
          className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4"
        >
          {collection.members.map((m) => (
            <li
              key={m.id}
              className="overflow-hidden rounded-lg border bg-card"
            >
              <Link
                href={`/models/${m.slug}`}
                prefetch={false}
                className="block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring"
              >
                <div className="studio-gradient relative aspect-[4/3]">
                  {m.thumbnailUrl ? (
                    <Image
                      src={m.thumbnailUrl}
                      alt=""
                      fill
                      unoptimized
                      sizes="(min-width: 1024px) 25vw, 50vw"
                      className="object-contain p-3"
                    />
                  ) : null}
                </div>
                <p className="truncate p-3 text-sm font-medium">{m.title}</p>
              </Link>
              {canEdit ? (
                <div className="px-3 pb-3">
                  <RemoveFromCollection
                    collectionId={collection.id}
                    modelId={m.id}
                    title={m.title}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {collection.nextCursor ? (
        <Link
          href={`/collections/${collection.id}?cursor=${encodeURIComponent(collection.nextCursor)}`}
          className="text-sm underline"
        >
          Next page
        </Link>
      ) : null}
      {canEdit ? (
        <CollectionForm
          existing={{
            id: collection.id,
            name: collection.name,
            description: collection.description,
            visibility: collection.visibility,
          }}
        />
      ) : null}
    </div>
  );
}
