import type { Metadata } from "next";
import Link from "next/link";
import { KitCard } from "@/components/kits/kit-card";
import { buttonVariants } from "@/components/ui/button";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listKits } from "@/server/services/kits";

export const metadata: Metadata = { title: "Kits" };

const GRID_CLASS = "grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4";

export default async function KitsPage() {
  const db = getDb();
  const actor = await getWebActor();
  const [all, mine] = await Promise.all([
    listKits(db, actor, { limit: 24 }),
    actor ? listKits(db, actor, { owner: "me", limit: 24 }) : null,
  ]);

  return (
    <div className="flex flex-col gap-8 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Kits</h1>
        {actor ? (
          <Link href="/kits/new" className={buttonVariants()}>
            New kit
          </Link>
        ) : null}
      </div>
      {mine ? (
        <section
          aria-labelledby="my-kits-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="my-kits-heading" className="text-lg font-semibold">
            Your kits
          </h2>
          {mine.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              You have no kits yet.
            </p>
          ) : (
            <ul className={GRID_CLASS}>
              {mine.items.map((kit) => (
                <li key={kit.id}>
                  <KitCard kit={kit} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      <section
        aria-labelledby="public-kits-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="public-kits-heading" className="text-lg font-semibold">
          Public kits
        </h2>
        {all.items.length === 0 ? (
          <p className="rounded-lg border border-dashed py-16 text-center text-muted-foreground">
            No kits yet.
          </p>
        ) : (
          <ul className={GRID_CLASS}>
            {all.items.map((kit) => (
              <li key={kit.id}>
                <KitCard kit={kit} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
