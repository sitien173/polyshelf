import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { fulfillRequest } from "@/server/services/requests";
import { fulfillRequestInput } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const POST = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/requests/:id/fulfill" },
  async ({ req, actor, params }) => {
    const { model } = fulfillRequestInput.parse(await req.json());
    const db = getDb();
    return requestView(
      await fulfillRequest(
        db,
        actor as NonNullable<typeof actor>,
        params.id,
        model,
      ),
      actor,
      getStorage(),
      db,
    );
  },
);
