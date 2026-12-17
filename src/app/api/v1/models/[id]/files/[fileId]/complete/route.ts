import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { completeUpload } from "@/server/services/files";
import { getStorage } from "@/server/storage/s3";

/** The `fileId` path segment is the `uploadId` that `POST /models/{id}/files` returns. */
export const POST = apiRoute<{ id: string; fileId: string }>(
  { auth: "write", route: "/api/v1/models/:id/files/:fileId/complete" },
  async ({ actor, params }) =>
    completeUpload(
      getDb(),
      getStorage(),
      actor as NonNullable<typeof actor>,
      params.id,
      params.fileId,
      { enqueue },
    ),
);
