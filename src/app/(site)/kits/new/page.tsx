import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KitForm } from "@/components/kits/kit-form";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listMyModels } from "@/server/services/models";

export const metadata: Metadata = { title: "New kit" };

export default async function NewKitPage() {
  const actor = await getWebActor();
  if (!actor) redirect(`/?signin=1&next=${encodeURIComponent("/kits/new")}`);
  // A kit holds only models of its owner. The ZIP holds only ready ones.
  const page = await listMyModels(getDb(), actor, { limit: 100 });

  return (
    <div className="flex flex-col gap-6 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">New kit</h1>
      <KitForm
        models={page.items
          .filter((m) => m.status === "ready")
          .map((m) => ({ id: m.id, title: m.title }))}
      />
    </div>
  );
}
