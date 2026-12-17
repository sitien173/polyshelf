import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { deleteModel, getModel, updateModel } from "@/server/services/models";
import { updateModelInput } from "@/server/services/schemas";

type Params = { id: string };

export const GET = apiRoute<Params>(
  { auth: "public", route: "/api/v1/models/:id" },
  async ({ actor, params }) => getModel(getDb(), actor, params.id),
);

export const PATCH = apiRoute<Params>(
  { auth: "write", route: "/api/v1/models/:id" },
  async ({ req, actor, params }) => {
    const input = updateModelInput.parse(await req.json());
    return updateModel(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
      {
        enqueue,
      },
    );
  },
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route: "/api/v1/models/:id" },
  async ({ actor, params }) => {
    await deleteModel(getDb(), actor as NonNullable<typeof actor>, params.id, {
      enqueue,
    });
    return new Response(null, { status: 204 });
  },
);
