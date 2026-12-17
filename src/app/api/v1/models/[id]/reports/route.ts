import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createReport } from "@/server/services/reports";
import { reportInput } from "@/server/services/schemas";

export const POST = apiRoute<{ id: string }>(
  { auth: "write", route: "/api/v1/models/:id/reports" },
  async ({ req, actor, params }) => {
    const input = reportInput.parse(await req.json());
    await createReport(
      getDb(),
      actor as NonNullable<typeof actor>,
      params.id,
      input,
    );
    return Response.json({ ok: true }, { status: 201 });
  },
);
