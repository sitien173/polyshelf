import { Tabs } from "@base-ui/react/tabs";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ApiKeys } from "@/components/dashboard/api-keys";
import { MyModels } from "@/components/dashboard/my-models";
import { RequestList } from "@/components/requests/request-list";
import { getEnv } from "@/lib/env";
import { requestView } from "@/server/api/openapi";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listApiKeys } from "@/server/services/api-keys";
import { listCategories } from "@/server/services/categories";
import { listMyModels } from "@/server/services/models";
import { listRequests } from "@/server/services/requests";
import { getStorage } from "@/server/storage/s3";

export const metadata: Metadata = { title: "Dashboard" };

const TAB_CLASS =
  "rounded-full px-3.5 py-1.5 text-sm text-muted-foreground outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-[active]:bg-accent data-[active]:text-foreground";

export default async function DashboardPage() {
  const actor = await getWebActor();
  if (!actor) redirect(`/?signin=1&next=${encodeURIComponent("/dashboard")}`);
  const db = getDb();
  const [models, requests, keys, categories] = await Promise.all([
    listMyModels(db, actor, { limit: 100 }).then((page) => page.items),
    listRequests(db, { mine: actor }),
    listApiKeys(actor),
    listCategories(db),
  ]);
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  // The view adds the images, and the note only for a viewer who may read it.
  const views = await Promise.all(
    requests.items.map((r) => requestView(r, actor, getStorage(), db)),
  );
  const mcpUrl = `${new URL(getEnv().BETTER_AUTH_URL).origin}/api/mcp`;

  return (
    <div className="flex flex-col gap-6 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
      <Tabs.Root defaultValue="models" className="flex flex-col gap-6">
        <Tabs.List aria-label="Dashboard sections" className="flex gap-1">
          <Tabs.Tab value="models" className={TAB_CLASS}>
            My models
          </Tabs.Tab>
          <Tabs.Tab value="requests" className={TAB_CLASS}>
            My requests
          </Tabs.Tab>
          <Tabs.Tab value="keys" className={TAB_CLASS}>
            API keys
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="models">
          <MyModels
            models={models.map((m) => ({
              ...m,
              updatedAt: m.updatedAt.toISOString(),
            }))}
          />
        </Tabs.Panel>
        <Tabs.Panel value="requests">
          <RequestList
            userId={actor.userId}
            isAdmin={actor.role === "admin"}
            readyModels={models
              .filter((m) => m.status === "ready")
              .map((m) => ({ id: m.id, title: m.title }))}
            requests={views.map((r) => ({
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
              note: r.note ?? null,
              images: r.images.map(({ id, url }) => ({ id, url })),
            }))}
          />
        </Tabs.Panel>
        <Tabs.Panel value="keys">
          <ApiKeys
            mcpUrl={mcpUrl}
            keys={keys.map((k) => ({
              id: k.id,
              name: k.name,
              start: k.start,
              permission: k.permission,
              createdAt: k.createdAt.toISOString(),
              expiresAt: k.expiresAt?.toISOString() ?? null,
            }))}
          />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
