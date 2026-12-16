import { Box, Download } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ModelCard as ModelCardData } from "@/server/services/models";

export function ModelCard({
  model,
  priority = false,
}: {
  model: ModelCardData;
  priority?: boolean;
}) {
  return (
    <article
      className="model-card group relative overflow-hidden rounded-lg border bg-card"
      data-testid="model-card"
    >
      <Link
        href={`/models/${model.slug}`}
        prefetch={false}
        className="block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <div className="studio-gradient relative aspect-[4/3] overflow-hidden">
          {model.thumbnailUrl ? (
            <Image
              src={model.thumbnailUrl}
              alt=""
              fill
              unoptimized
              priority={priority}
              sizes="(min-width: 1536px) 16vw, (min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
              className="object-contain p-3"
            />
          ) : (
            <div
              role="img"
              aria-label={`No preview for ${model.category?.name ?? "this model"}`}
              className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground"
            >
              <Box aria-hidden="true" className="size-10" strokeWidth={1.25} />
              {model.category ? (
                <span className="text-xs">{model.category.name}</span>
              ) : null}
            </div>
          )}
          <span
            aria-hidden="true"
            className="download-pill absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
          >
            <Download className="size-3.5" />
            Download
          </span>
        </div>
        <div className="flex flex-col gap-0.5 p-3">
          <h3 className="truncate text-sm font-medium">{model.title}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {model.ownerName}
            {model.category ? ` · ${model.category.name}` : ""}
          </p>
        </div>
      </Link>
    </article>
  );
}
