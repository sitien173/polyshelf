import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import {
  addCollectionModels,
  removeCollectionModels,
} from "@/server/services/collections";
import { collectionModelsInput } from "@/server/services/schemas";

type Params = { id: string };

const route = "/api/v1/collections/:id/models";

export const POST = apiRoute<Params>(
  { auth: "write", route },
  async ({ req, actor, params }) => {
    const { models } = collectionModelsInput.parse(await req.json());
    return addCollectionModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      models,
    );
  },
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route },
  async ({ req, actor, params }) => {
    const { models } = collectionModelsInput.parse(await req.json());
    return removeCollectionModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      models,
    );
  },
);
