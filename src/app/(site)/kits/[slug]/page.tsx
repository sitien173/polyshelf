import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { KitDownload } from "@/components/kits/kit-download";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/services/errors";
import { getKit } from "@/server/services/kits";
import { getStorage } from "@/server/storage/s3";

const load = cache(async (slug: string) => {
  const actor = await getWebActor();
  try {
    return { actor, kit: await getKit(getDb(), getStorage(), actor, slug) };
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { kit } = await load((await params).slug);
  return { title: kit.title, description: kit.description.slice(0, 160) };
}

export default async function KitPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { actor, kit } = await load((await params).slug);
  // The link is a hint. The service checks the owner on every change.
  const canEdit =
    !!actor && (actor.userId === kit.ownerId || actor.role === "admin");

  return (
    <div className="flex flex-col gap-8 pb-12">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{kit.owner.name}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{kit.title}</h1>
          {kit.visibility === "unlisted" ? (
            <Badge variant="secondary">Unlisted</Badge>
          ) : null}
        </div>
        {kit.description ? (
          <p className="max-w-2xl text-sm leading-relaxed whitespace-pre-wrap">
            {kit.description}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        {actor ? (
          <KitDownload key={kit.slug} slug={kit.slug} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Sign in to download this kit.
          </p>
        )}
        {canEdit ? (
          <Link
            href={`/kits/${kit.slug}/edit`}
            className={buttonVariants({ variant: "outline" })}
          >
            Edit kit
          </Link>
        ) : null}
      </div>
      {kit.members.length === 0 ? (
        <p className="text-sm text-muted-foreground">This kit is empty.</p>
      ) : (
        <ol
          aria-label="Kit models"
          className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4"
        >
          {kit.members.map((m) => (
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
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
