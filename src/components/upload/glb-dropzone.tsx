"use client";

import { FileBox } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { formatBytes } from "@/components/models/model-info";
import { ModelViewer } from "@/components/models/model-viewer";
import { cn } from "@/lib/utils";

/**
 * Drop zone for the GLB file. The native file input stays in the page, so a
 * keyboard user picks a file with it. A chosen file shows in a live viewer.
 * `previewRef` points at the box around the viewer, so the form can capture a thumbnail.
 */
export function GlbDropzone({
  id,
  file,
  onChange,
  previewRef,
  invalid,
  describedBy,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  previewRef: RefObject<HTMLDivElement | null>;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [dragging, setDragging] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  function pick(files: FileList | null) {
    const chosen = files?.[0] ?? null;
    if (chosen && !/\.glb$/i.test(chosen.name)) return;
    onChange(chosen);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drag and drop only adds to the file input, which stays the accessible control */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          pick(event.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
          dragging ? "border-ring bg-muted" : "border-input",
          invalid && "border-destructive",
        )}
      >
        <FileBox
          aria-hidden="true"
          className="size-8 text-muted-foreground"
          strokeWidth={1.25}
        />
        <p className="text-sm text-muted-foreground">
          Drop a .glb file here, or choose one.
        </p>
        <input
          id={id}
          type="file"
          accept=".glb,model/gltf-binary"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="max-w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-background file:px-2.5 file:py-1 file:text-sm file:font-medium"
          onChange={(event) => pick(event.target.files)}
        />
        {file ? (
          <p className="text-xs text-muted-foreground">
            {file.name} · {formatBytes(file.size)}
          </p>
        ) : null}
      </div>
      {url ? (
        <div
          ref={previewRef}
          className="aspect-[4/3] overflow-hidden rounded-xl border"
        >
          <ModelViewer
            src={url}
            poster={null}
            alt="Preview of the chosen file"
          />
        </div>
      ) : null}
    </div>
  );
}
