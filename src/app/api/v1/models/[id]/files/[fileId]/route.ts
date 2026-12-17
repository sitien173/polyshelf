import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { deleteFile, getUploadStatus } from "@/server/services/files";
import { getStorage } from "@/server/storage/s3";

type Params = { id: string; fileId: string };

/** The `fileId` path segment is the `uploadId` that `POST /models/{id}/files` returns. */
export const GET = apiRoute<Params>(
  { auth: "read", route: "/api/v1/models/:id/files/:fileId" },
  async ({ actor, params }) =>
    getUploadStatus(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      params.fileId,
    ),
);

export const DELETE = apiRoute<Params>(
  { auth: "write", route: "/api/v1/models/:id/files/:fileId" },
  async ({ actor, params }) => {
    await deleteFile(
      getDb(),
      getStorage(),
      actor as NonNullable<typeof actor>,
      params.id,
      params.fileId,
      { enqueue },
    );
    return new Response(null, { status: 204 });
  },
);
