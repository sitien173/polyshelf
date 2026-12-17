import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { deleteKit, getKit, updateKit } from "@/server/services/kits";
import { updateKitInput } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

type Params = { id: string };

export const GET = apiRoute<Params>(
  { auth: "public", route: "/api/v1/kits/:id" },
  async ({ actor, params }) => getKit(getDb(), getStorage(), actor, params.id),
);

export const PATCH = apiRoute<Params>(
  { auth: "write", route: "/api/v1/kits/:id" },
  async ({ req, actor, params }) => {
    const input = updateKitInput.parse(await req.json());
    return updateKit(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
      { enqueue },
    );
  },
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route: "/api/v1/kits/:id" },
  async ({ actor, params }) => {
    await deleteKit(getDb(), actor as NonNullable<typeof actor>, params.id);
    return new Response(null, { status: 204 });
  },
);
