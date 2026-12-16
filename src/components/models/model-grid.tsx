import type { ModelCard as ModelCardData } from "@/server/services/models";
import { ModelCard } from "./model-card";

export const GRID_CLASS =
  "grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6";

export function ModelGrid({
  models,
  emptyMessage = "No models found.",
  priorityCount = 0,
}: {
  models: ModelCardData[];
  emptyMessage?: string;
  priorityCount?: number;
}) {
  if (models.length === 0) {
    return (
      <p className="rounded-lg border border-dashed py-16 text-center text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }
  return (
    <ul className={GRID_CLASS}>
      {models.map((model, index) => (
        <li key={model.id}>
          <ModelCard model={model} priority={index < priorityCount} />
        </li>
      ))}
    </ul>
  );
}
