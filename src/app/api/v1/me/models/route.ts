import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { listMyModels } from "@/server/services/models";
import { listMyModelsQuery } from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "read", route: "/api/v1/me/models" },
  async ({ req, actor }) =>
    listMyModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      listMyModelsQuery.parse(
        Object.fromEntries(new URL(req.url).searchParams),
      ),
    ),
);
