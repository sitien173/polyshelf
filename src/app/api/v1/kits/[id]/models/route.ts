import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import {
  addKitModels,
  removeKitModels,
  reorderKitModels,
} from "@/server/services/kits";
import {
  kitModelsInput,
  reorderKitModelsInput,
} from "@/server/services/schemas";

type Params = { id: string };

const route = "/api/v1/kits/:id/models";

export const POST = apiRoute<Params>(
  { auth: "write", route },
  async ({ req, actor, params }) => {
    const { models } = kitModelsInput.parse(await req.json());
    return addKitModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      models,
      { enqueue },
    );
  },
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route },
  async ({ req, actor, params }) => {
    const { models } = kitModelsInput.parse(await req.json());
    return removeKitModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      models,
      { enqueue },
    );
  },
);

export const PUT = apiRoute<Params>(
  { auth: "write", route },
  async ({ req, actor, params }) => {
    const { models } = reorderKitModelsInput.parse(await req.json());
    return reorderKitModels(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      models,
      { enqueue },
    );
  },
);
