import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import {
  createCollection,
  listMyCollections,
} from "@/server/services/collections";
import {
  createCollectionInput,
  listCollectionsQuery,
} from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "read", route: "/api/v1/collections" },
  async ({ req, actor }) => {
    const query = listCollectionsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return listMyCollections(
      getDb(),
      actor as NonNullable<typeof actor>,
      query,
    );
  },
);

export const POST = apiRoute<Record<string, never>>(
  { auth: "write", route: "/api/v1/collections" },
  async ({ req, actor }) => {
    const input = createCollectionInput.parse(await req.json());
    const created = await createCollection(
      getDb(),
      actor as NonNullable<typeof actor>,
      input,
    );
    return Response.json(created, { status: 201 });
  },
);
