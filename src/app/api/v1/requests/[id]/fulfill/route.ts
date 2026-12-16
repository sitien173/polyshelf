import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { fulfillRequest } from "@/server/services/requests";
import { fulfillRequestInput } from "@/server/services/schemas";

export const POST = apiRoute<{ id: string }>(
  { auth: "write" },
  async ({ req, actor, params }) => {
    const { model } = fulfillRequestInput.parse(await req.json());
    return requestView(
      await fulfillRequest(
        getDb(),
        actor as NonNullable<typeof actor>,
        params.id,
        model,
      ),
    );
  },
);
