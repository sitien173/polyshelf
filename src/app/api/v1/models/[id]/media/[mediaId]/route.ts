import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { deleteMedia } from "@/server/services/files";
import { getStorage } from "@/server/storage/s3";

export const DELETE = apiRoute<{ id: string; mediaId: string }>(
  { auth: "write", route: "/api/v1/models/:id/media/:mediaId" },
  async ({ actor, params }) => {
    await deleteMedia(
      getDb(),
      getStorage(),
      actor as NonNullable<typeof actor>,
      params.id,
      params.mediaId,
    );
    return new Response(null, { status: 204 });
  },
);
