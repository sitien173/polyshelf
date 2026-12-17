import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createRequestUpload } from "@/server/services/files";
import { requestImageInput } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const POST = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/requests/:id/images" },
  async ({ req, actor, params }) => {
    const input = requestImageInput.parse(await req.json());
    const created = await createRequestUpload(
      getDb(),
      getStorage(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
    );
    return Response.json(created, { status: 201 });
  },
);
