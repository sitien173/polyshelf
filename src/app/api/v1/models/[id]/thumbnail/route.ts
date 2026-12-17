import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { setThumbnail } from "@/server/services/models";
import { setThumbnailInput } from "@/server/services/schemas";

export const PUT = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/models/:id/thumbnail" },
  async ({ req, actor, params }) => {
    const input = setThumbnailInput.parse(await req.json());
    await setThumbnail(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      input.mediaId,
    );
    return { updated: true };
  },
);
