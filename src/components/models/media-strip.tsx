"use client";

import { Box } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { ModelViewer } from "./model-viewer";

export type StripImage = { id: string; url: string; label: string };

const THUMB_CLASS =
  "relative size-16 shrink-0 overflow-hidden rounded-lg border bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring aria-pressed:border-primary";

export function MediaStrip({
  viewer,
  images,
  title,
}: {
  viewer: { src: string; poster: string | null } | null;
  images: StripImage[];
  title: string;
}) {
  const [selected, setSelected] = useState<string | null>(
    viewer ? null : (images[0]?.id ?? null),
  );
  const image = images.find((i) => i.id === selected);

  return (
    <div className="flex flex-col gap-3">
      <div className="studio-gradient relative aspect-[4/3] overflow-hidden rounded-xl border">
        {viewer ? (
          <div className={cn("size-full", image && "hidden")}>
            <ModelViewer
              src={viewer.src}
              poster={viewer.poster}
              alt={`3D model of ${title}`}
            />
          </div>
        ) : null}
        {image ? (
          <Image
            src={image.url}
            alt={image.label}
            fill
            unoptimized
            sizes="(min-width: 1024px) 60vw, 100vw"
            className="object-contain"
          />
        ) : null}
        {!viewer && !image ? (
          <div
            role="img"
            aria-label="No preview available"
            className="flex size-full items-center justify-center text-muted-foreground"
          >
            <Box aria-hidden="true" className="size-12" strokeWidth={1.25} />
          </div>
        ) : null}
      </div>
      {(viewer ? 1 : 0) + images.length > 1 ? (
        <ul className="flex gap-2 overflow-x-auto" aria-label="Media">
          {viewer ? (
            <li>
              <button
                type="button"
                aria-label="3D view"
                aria-pressed={selected === null}
                className={cn(
                  THUMB_CLASS,
                  "flex items-center justify-center text-xs font-medium",
                )}
                onClick={() => setSelected(null)}
              >
                3D
              </button>
            </li>
          ) : null}
          {images.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-label={item.label}
                aria-pressed={selected === item.id}
                className={THUMB_CLASS}
                onClick={() => setSelected(item.id)}
              >
                <Image
                  src={item.url}
                  alt=""
                  fill
                  unoptimized
                  sizes="64px"
                  className="object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
