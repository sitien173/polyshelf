import { Layers } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { HighlightedText } from "@/components/search/highlighted-text";
import type { KitCard as KitCardData } from "@/server/services/kits";

export function KitCard({
  kit,
  snippet,
}: {
  kit: KitCardData;
  snippet?: { text: string; ranges: [number, number][] } | null;
}) {
  return (
    <article
      className="group relative overflow-hidden rounded-lg border bg-card"
      data-testid="kit-card"
    >
      <Link
        href={`/kits/${kit.slug}`}
        prefetch={false}
        className="block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <div className="studio-gradient relative aspect-[4/3] overflow-hidden">
          {kit.coverUrl ? (
            <Image
              src={kit.coverUrl}
              alt=""
              fill
              unoptimized
              sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
              className="object-contain p-3"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <Layers
                aria-hidden="true"
                className="size-10"
                strokeWidth={1.25}
              />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-0.5 p-3">
          <h3 className="truncate text-sm font-medium">{kit.title}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {kit.ownerName} · {kit.memberCount}{" "}
            {kit.memberCount === 1 ? "model" : "models"}
          </p>
        </div>
      </Link>
      {snippet ? (
        <HighlightedText
          text={snippet.text}
          ranges={snippet.ranges}
          className="px-3 pb-3 text-xs text-muted-foreground"
        />
      ) : null}
    </article>
  );
}
