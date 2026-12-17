import { apiRoute } from "@/server/api/handler";
import { hashIp } from "@/server/auth/ip";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db/client";
import { searchQuery } from "@/server/services/schemas";
import { searchModels } from "@/server/services/search";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/models/search" },
  async ({ req, actor }) => {
    if (!actor) checkRateLimit("search_anon", hashIp(req.headers));
    const query = searchQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return searchModels(getDb(), actor, query);
  },
);
