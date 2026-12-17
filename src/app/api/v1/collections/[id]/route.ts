import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import {
  deleteCollection,
  getCollection,
  updateCollection,
} from "@/server/services/collections";
import {
  listCollectionsQuery,
  updateCollectionInput,
} from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

type Params = { id: string };

export const GET = apiRoute<Params>(
  { auth: "public", route: "/api/v1/collections/:id" },
  async ({ req, actor, params }) => {
    const query = listCollectionsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return getCollection(getDb(), getStorage(), actor, params.id, query);
  },
);

export const PATCH = apiRoute<Params>(
  { auth: "write", route: "/api/v1/collections/:id" },
  async ({ req, actor, params }) => {
    const input = updateCollectionInput.parse(await req.json());
    return updateCollection(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
    );
  },
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route: "/api/v1/collections/:id" },
  async ({ actor, params }) => {
    await deleteCollection(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
    );
    return new Response(null, { status: 204 });
  },
);
