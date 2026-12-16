import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { cancelRequest } from "@/server/services/requests";

export const POST = apiRoute<{ id: string }>(
  { auth: "write" },
  async ({ actor, params }) =>
    requestView(
      await cancelRequest(
        getDb(),
        actor as NonNullable<typeof actor>,
        params.id,
      ),
    ),
);
