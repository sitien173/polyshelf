import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { claimRequest } from "@/server/services/requests";

export const POST = apiRoute<{ id: string }>(
  { auth: "write" },
  async ({ actor, params }) =>
    requestView(
      await claimRequest(
        getDb(),
        actor as NonNullable<typeof actor>,
        params.id,
      ),
    ),
);
