import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RequestForm } from "@/components/requests/request-form";
import { RequestList } from "@/components/requests/request-list";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { listMyModels } from "@/server/services/models";
import { listRequests } from "@/server/services/requests";
import { requestStatus } from "@/server/services/schemas";

export const metadata: Metadata = { title: "Requests" };

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const actor = await getWebActor();
  if (!actor) redirect(`/?signin=1&next=${encodeURIComponent("/requests")}`);
  const { status: rawStatus } = await searchParams;
  const status = requestStatus.safeParse(rawStatus);
  const db = getDb();
  const [page, categories, models] = await Promise.all([
    listRequests(db, { status: status.success ? status.data : undefined }),
    listCategories(db),
    listMyModels(db, actor, { limit: 100 }),
  ]);
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="flex flex-col gap-8 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Requests</h1>
      <RequestForm categories={categories.map((c) => c.name)} />
      <RequestList
        showFilter
        filterStatus={status.success ? status.data : undefined}
        userId={actor.userId}
        isAdmin={actor.role === "admin"}
        readyModels={models
          .filter((m) => m.status === "ready")
          .map((m) => ({ id: m.id, title: m.title }))}
        requests={page.items.map((r) => ({
          id: r.id,
          title: r.title,
          prompt: r.prompt,
          status: r.status,
          requesterId: r.requesterId,
          claimedBy: r.claimedBy,
          fulfilledModelId: r.fulfilledModelId,
          categoryName: r.categoryId
            ? (categoryNames.get(r.categoryId) ?? null)
            : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
