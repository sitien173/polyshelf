import { apiRoute } from "@/server/api/handler";
import { hashIp } from "@/server/auth/ip";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db/client";
import { searchKits } from "@/server/services/kits";
import { searchPageQuery } from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/kits/search" },
  async ({ req, actor }) => {
    if (!actor) checkRateLimit("search_anon", hashIp(req.headers));
    const query = searchPageQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return searchKits(getDb(), getStorage(), actor, query);
  },
);
