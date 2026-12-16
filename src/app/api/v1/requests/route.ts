import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/services/errors";
import { createRequest, listRequests } from "@/server/services/requests";
import {
  createRequestInput,
  listRequestsQuery,
} from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public" },
  async ({ req, actor }) => {
    const query = listRequestsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    if (query.mine === "true" && !actor) {
      throw new AppError("unauthorized", "Authentication required.");
    }
    const page = await listRequests(getDb(), {
      status: query.status,
      mine: query.mine === "true" ? (actor ?? undefined) : undefined,
      cursor: query.cursor,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(requestView) };
  },
);

export const POST = apiRoute<Record<string, never>>(
  { auth: "write" },
  async ({ req, actor }) => {
    const input = createRequestInput.parse(await req.json());
    const created = await createRequest(
      getDb(),
      actor as NonNullable<typeof actor>,
      input,
    );
    return Response.json(requestView(created), { status: 201 });
  },
);
