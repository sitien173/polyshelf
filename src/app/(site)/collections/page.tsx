import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CollectionCard } from "@/components/collections/collection-card";
import { CollectionForm } from "@/components/collections/collection-form";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listMyCollections } from "@/server/services/collections";

export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsPage() {
  const actor = await getWebActor();
  if (!actor) {
    redirect(`/?signin=1&next=${encodeURIComponent("/collections")}`);
  }
  const page = await listMyCollections(getDb(), actor, { limit: 60 });

  return (
    <div className="flex flex-col gap-8 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Collections</h1>
      <CollectionForm />
      {page.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          You have no collections yet.
        </p>
      ) : (
        <ul
          aria-label="Your collections"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {page.items.map((collection) => (
            <li key={collection.id}>
              <CollectionCard collection={collection} showVisibility />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
