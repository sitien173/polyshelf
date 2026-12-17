import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { completeRequestUpload } from "@/server/services/files";

/** The `imageId` path segment is the `uploadId` that `POST /requests/{id}/images` returns. */
export const POST = apiRoute<{ id: string; imageId: string }>(
  { auth: "write", route: "/api/v1/requests/:id/images/:imageId/complete" },
  async ({ actor, params }) =>
    completeRequestUpload(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      params.imageId,
      enqueue,
    ),
);
