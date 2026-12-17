import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { relatedQuery } from "@/server/services/schemas";
import { relatedModels } from "@/server/services/search";

export const GET = apiRoute<{ id: string }>(
  { auth: "public", route: "/api/v1/models/:id/related" },
  async ({ req, actor, params }) => {
    const { limit } = relatedQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return { items: await relatedModels(getDb(), actor, params.id, limit) };
  },
);
