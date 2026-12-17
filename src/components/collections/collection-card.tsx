import { FolderOpen } from "lucide-react";
import Link from "next/link";
import { HighlightedText } from "@/components/search/highlighted-text";
import { Badge } from "@/components/ui/badge";
import type { CollectionCard as CollectionCardData } from "@/server/services/collections";

export function CollectionCard({
  collection,
  showVisibility = false,
  snippet,
}: {
  collection: CollectionCardData;
  showVisibility?: boolean;
  snippet?: { text: string; ranges: [number, number][] } | null;
}) {
  return (
    <article
      className="flex flex-col gap-2 rounded-lg border bg-card p-3"
      data-testid="collection-card"
    >
      <Link
        href={`/collections/${collection.id}`}
        prefetch={false}
        className="flex items-center gap-3 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <FolderOpen
          aria-hidden="true"
          className="size-8 shrink-0 text-muted-foreground"
          strokeWidth={1.25}
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">
            {collection.name}
          </span>
          <span className="text-xs text-muted-foreground">
            {collection.itemCount}{" "}
            {collection.itemCount === 1 ? "model" : "models"}
          </span>
        </span>
      </Link>
      {showVisibility ? (
        <div>
          <Badge variant="secondary">{collection.visibility}</Badge>
        </div>
      ) : null}
      {snippet ? (
        <HighlightedText
          text={snippet.text}
          ranges={snippet.ranges}
          className="text-xs text-muted-foreground"
        />
      ) : null}
    </article>
  );
}
