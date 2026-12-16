import type { ModelDetail } from "@/server/services/models";

const LICENSES: Record<ModelDetail["license"], string> = {
  cc0: "CC0 (public domain)",
  "cc-by-4.0": "CC BY 4.0",
  "cc-by-nc-4.0": "CC BY-NC 4.0",
  "all-rights-reserved": "All rights reserved",
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "Unknown";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

function count(value: number | undefined): string {
  return value === undefined ? "Unknown" : value.toLocaleString("en-US");
}

export function ModelInfo({ model }: { model: ModelDetail }) {
  const rows: [string, string][] = [
    ["Vertices", count(model.stats.vertexCount)],
    ["Triangles", count(model.stats.triangleCount)],
    ["Materials", count(model.stats.materials)],
    ["Textures", count(model.stats.textures)],
    ["File size", formatBytes(model.stats.fileSize)],
    [
      "Formats",
      model.files
        .filter((f) => f.status === "ready")
        .map((f) => f.kind.toUpperCase())
        .join(", ") || "None",
    ],
    ["License", LICENSES[model.license]],
    [
      "Created",
      model.createdAt.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      }),
    ],
  ];
  return (
    <section
      aria-labelledby="model-info-heading"
      className="flex flex-col gap-2"
    >
      <h2 id="model-info-heading" className="text-sm font-medium">
        Model Info
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg border bg-card p-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
