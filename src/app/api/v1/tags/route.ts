import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { listTagsQuery } from "@/server/services/schemas";
import { listTags } from "@/server/services/tags";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/tags" },
  async ({ req }) => {
    const { limit } = listTagsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return { items: await listTags(getDb(), { limit }) };
  },
);
