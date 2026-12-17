import { Tabs } from "@base-ui/react/tabs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryMerge } from "@/components/admin/category-merge";
import {
  ModelVisibility,
  ReportsTable,
} from "@/components/admin/reports-table";
import { SystemStatusPanels } from "@/components/admin/system-status";
import { UsersTable } from "@/components/admin/users-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getEnv } from "@/lib/env";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { listReports } from "@/server/services/reports";
import { getSystemStatus } from "@/server/services/system-status";
import { listUsers } from "@/server/services/users";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const TAB_CLASS =
  "rounded-full px-3.5 py-1.5 text-sm text-muted-foreground outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-[active]:bg-accent data-[active]:text-foreground";

const TABS = ["reports", "models", "users", "categories", "status"] as const;
type TabName = (typeof TABS)[number];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getWebActor();
  if (actor?.role !== "admin") notFound();
  const params = await searchParams;
  const tabParam = first(params.tab);
  const tab: TabName = TABS.find((t) => t === tabParam) ?? "reports";
  const q = first(params.q)?.trim() ?? "";
  const cursor = first(params.cursor);
  const db = getDb();

  const env = getEnv();
  const [reports, users, categories, status] = await Promise.all([
    listReports(db, actor, {
      status: "open",
      cursor: tab === "reports" ? cursor : undefined,
    }),
    listUsers(db, actor, {
      q,
      cursor: tab === "users" ? cursor : undefined,
    }),
    listCategories(db),
    // Tabs switch on the client, so the status data loads with the page.
    getSystemStatus(db, actor, {
      fetch,
      lokiUrl: env.LOKI_URL,
      prometheusUrl: env.PROMETHEUS_URL,
    }),
  ]);

  return (
    <div className="flex flex-col gap-6 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
      <Tabs.Root defaultValue={tab} className="flex flex-col gap-6">
        <Tabs.List aria-label="Admin sections" className="flex gap-1">
          <Tabs.Tab value="reports" className={TAB_CLASS}>
            Reports
          </Tabs.Tab>
          <Tabs.Tab value="models" className={TAB_CLASS}>
            Models
          </Tabs.Tab>
          <Tabs.Tab value="users" className={TAB_CLASS}>
            Users
          </Tabs.Tab>
          <Tabs.Tab value="categories" className={TAB_CLASS}>
            Categories
          </Tabs.Tab>
          <Tabs.Tab value="status" className={TAB_CLASS}>
            Status
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="reports" className="flex flex-col gap-3">
          <ReportsTable
            reports={reports.items.map((r) => ({
              id: r.id,
              modelSlug: r.modelSlug,
              modelTitle: r.modelTitle,
              reason: r.reason,
              details: r.details,
            }))}
          />
          {reports.nextCursor ? (
            <Link
              href={`/admin?tab=reports&cursor=${encodeURIComponent(reports.nextCursor)}`}
              className="text-sm underline"
            >
              Next page
            </Link>
          ) : null}
        </Tabs.Panel>
        <Tabs.Panel value="models">
          <ModelVisibility />
        </Tabs.Panel>
        <Tabs.Panel value="users" className="flex flex-col gap-3">
          <form action="/admin" className="flex max-w-md gap-2">
            <input type="hidden" name="tab" value="users" />
            <Input
              name="q"
              defaultValue={q}
              placeholder="Search by name or email"
              aria-label="Search users"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          <UsersTable
            currentUserId={actor.userId}
            users={users.items.map((u) => ({
              id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              banned: u.banned,
            }))}
          />
          {users.nextCursor ? (
            <Link
              href={`/admin?tab=users&q=${encodeURIComponent(q)}&cursor=${encodeURIComponent(users.nextCursor)}`}
              className="text-sm underline"
            >
              Next page
            </Link>
          ) : null}
        </Tabs.Panel>
        <Tabs.Panel value="categories">
          <CategoryMerge
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              modelCount: c.modelCount,
            }))}
          />
        </Tabs.Panel>
        <Tabs.Panel value="status">
          <SystemStatusPanels status={status} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
