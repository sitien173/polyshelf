import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { enqueue } from "@/server/queue/boss";
import { createKit, listKits } from "@/server/services/kits";
import { createKitInput, listKitsQuery } from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/kits" },
  async ({ req, actor }) => {
    const query = listKitsQuery.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    return listKits(getDb(), actor, query);
  },
);

export const POST = apiRoute<Record<string, never>>(
  { auth: "write", route: "/api/v1/kits" },
  async ({ req, actor }) => {
    const input = createKitInput.parse(await req.json());
    const created = await createKit(
      getDb(),
      actor as NonNullable<typeof actor>,
      input,
      { enqueue },
    );
    return Response.json(created, { status: 201 });
  },
);
