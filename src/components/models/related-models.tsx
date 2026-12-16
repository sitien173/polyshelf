import { getDb } from "@/server/db/client";
import { relatedModels } from "@/server/services/search";
import type { Actor } from "@/server/services/types";
import { ModelGrid } from "./model-grid";

const RELATED_LIMIT = 6;

export async function RelatedModels({
  modelId,
  actor,
}: {
  modelId: string;
  actor: Actor | null;
}) {
  const models = await relatedModels(getDb(), actor, modelId, RELATED_LIMIT);
  if (models.length === 0) return null;
  return (
    <section aria-labelledby="related-heading" className="flex flex-col gap-4">
      <h2 id="related-heading" className="text-xl font-semibold">
        Related models
      </h2>
      <ModelGrid models={models} />
    </section>
  );
}
