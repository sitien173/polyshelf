"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";

type Existing = { id: string; url: string; label: string };

/**
 * Reference images. New files show a preview and a remove button until they
 * upload. Images that are already on the model show without a remove button,
 * because no service removes one.
 */
export function ImageList({
  id,
  files,
  onChange,
  existing = [],
}: {
  id: string;
  files: File[];
  onChange: (files: File[]) => void;
  existing?: Existing[];
}) {
  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );
  useEffect(
    () => () => {
      for (const preview of previews) URL.revokeObjectURL(preview.url);
    },
    [previews],
  );

  return (
    <div className="flex flex-col gap-3">
      <input
        id={id}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="max-w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-background file:px-2.5 file:py-1 file:text-sm file:font-medium"
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (chosen.length > 0) onChange([...files, ...chosen]);
        }}
      />
      {existing.length + previews.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Reference images">
          {existing.map((image) => (
            <li
              key={image.id}
              className="relative size-20 overflow-hidden rounded-lg border bg-card"
            >
              <Image
                src={image.url}
                alt={image.label}
                fill
                unoptimized
                sizes="80px"
                className="object-cover"
              />
            </li>
          ))}
          {previews.map(({ file, url }) => (
            <li
              key={url}
              className="relative size-20 overflow-hidden rounded-lg border bg-card"
            >
              <Image
                src={url}
                alt={file.name}
                fill
                unoptimized
                sizes="80px"
                className="object-cover"
              />
              <Button
                type="button"
                variant="secondary"
                size="icon-xs"
                className="absolute top-1 right-1"
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((f) => f !== file))}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
