import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { cancelRequest } from "@/server/services/requests";
import { getStorage } from "@/server/storage/s3";

export const POST = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/requests/:id/cancel" },
  async ({ actor, params }) => {
    const db = getDb();
    return requestView(
      await cancelRequest(db, actor as NonNullable<typeof actor>, params.id),
      actor,
      getStorage(),
      db,
    );
  },
);
