import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { getRequest } from "@/server/services/requests";

export const GET = apiRoute<{ id: string }>(
  { auth: "public" },
  async ({ params }) => requestView(await getRequest(getDb(), params.id)),
);
