import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createUpload } from "@/server/services/files";
import { createUploadInput } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const POST = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/models/:id/files" },
  async ({ req, actor, params }) => {
    const input = createUploadInput.parse(await req.json());
    const created = await createUpload(
      getDb(),
      getStorage(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
    );
    return Response.json(created, { status: 201 });
  },
);
