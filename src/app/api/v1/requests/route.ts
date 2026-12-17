import { apiRoute } from "@/server/api/handler";
import { requestView } from "@/server/api/openapi";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/services/errors";
import { createRequestWithImages } from "@/server/services/files";
import { listRequests } from "@/server/services/requests";
import {
  createRequestInput,
  listRequestsQuery,
} from "@/server/services/schemas";
import { getStorage } from "@/server/storage/s3";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/requests" },
  async ({ req, actor }) => {
    const query = listRequestsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    if (query.mine === "true" && !actor) {
      throw new AppError("unauthorized", "Authentication required.");
    }
    const db = getDb();
    const page = await listRequests(db, {
      status: query.status,
      mine: query.mine === "true" ? (actor ?? undefined) : undefined,
      cursor: query.cursor,
      limit: query.limit,
    });
    const storage = getStorage();
    return {
      ...page,
      items: await Promise.all(
        page.items.map((row) => requestView(row, actor, storage, db)),
      ),
    };
  },
);

export const POST = apiRoute<Record<string, never>>(
  { auth: "write", route: "/api/v1/requests" },
  async ({ req, actor }) => {
    const input = createRequestInput.parse(await req.json());
    const db = getDb();
    const storage = getStorage();
    const { request, uploads } = await createRequestWithImages(
      db,
      storage,
      actor as NonNullable<typeof actor>,
      input,
    );
    return Response.json(
      { ...(await requestView(request, actor, storage, db)), uploads },
      { status: 201 },
    );
  },
);
