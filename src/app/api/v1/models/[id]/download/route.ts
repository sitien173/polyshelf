import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createDownload } from "@/server/services/downloads";
import { downloadQuery } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const GET = apiRoute<{ id: string }>(
  { auth: "read", route: "/api/v1/models/:id/download" },
  async ({ req, actor, params }) => {
    const { format } = downloadQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return createDownload(getDb(), getStorage(), actor, params.id, format);
  },
);
