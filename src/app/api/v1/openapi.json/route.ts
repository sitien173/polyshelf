import { apiRoute } from "@/server/api/handler";
import { buildOpenApi } from "@/server/api/openapi";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public" },
  async () => buildOpenApi(),
);
