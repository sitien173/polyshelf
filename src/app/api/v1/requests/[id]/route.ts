import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { updateRequest } from "@/server/services/files";
import { getRequest } from "@/server/services/requests";
import { updateRequestInput } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const GET = apiRoute<{ id: string }>(
  { auth: "public", route: "/api/v1/requests/:id" },
  async ({ actor, params }) => {
    const db = getDb();
    return requestView(
      await getRequest(db, params.id),
      actor,
      getStorage(),
      db,
    );
  },
);

export const PATCH = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/requests/:id" },
  async ({ req, actor, params }) => {
    const input = updateRequestInput.parse(await req.json());
    const db = getDb();
    const storage = getStorage();
    const { request, uploads } = await updateRequest(
      db,
      storage,
      actor as NonNullable<typeof actor>,
      params.id,
      input,
    );
    return { ...(await requestView(request, actor, storage, db)), uploads };
  },
);
