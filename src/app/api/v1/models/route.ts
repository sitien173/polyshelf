import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createModel, listModels } from "@/server/services/models";
import { createModelInput, listModelsQuery } from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/models" },
  async ({ req, actor }) => {
    const query = listModelsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return listModels(getDb(), actor, query);
  },
);

export const POST = apiRoute<Record<string, never>>(
  { auth: "write", route: "/api/v1/models" },
  async ({ req, actor }) => {
    const input = createModelInput.parse(await req.json());
    const created = await createModel(
      getDb(),
      actor as NonNullable<typeof actor>,
      input,
    );
    return Response.json(created, { status: 201 });
  },
);
