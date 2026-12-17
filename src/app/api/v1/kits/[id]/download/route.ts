import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { httpStatus } from "@/server/services/errors";
import { getKitDownload } from "@/server/services/kits";
import { getStorage } from "@/server/storage/s3";

export const GET = apiRoute<{ id: string }>(
  { auth: "read", route: "/api/v1/kits/:id/download" },
  async ({ actor, params }) => {
    const result = await getKitDownload(
      getDb(),
      getStorage(),
      actor,
      params.id,
      "rest",
      { enqueue },
    );
    if (result.status === "building") {
      return Response.json(result, {
        status: 202,
        headers: { "Retry-After": "30" },
      });
    }
    // A failed build is a state conflict. The caller changes the kit and asks again.
    if (result.status === "failed") {
      return Response.json(result, { status: httpStatus("conflict") });
    }
    return result;
  },
);
