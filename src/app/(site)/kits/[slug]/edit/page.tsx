import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { KitForm } from "@/components/kits/kit-form";
import { KitMembers } from "@/components/kits/kit-members";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/services/errors";
import { getKit } from "@/server/services/kits";
import { listMyModels } from "@/server/services/models";
import { getStorage } from "@/server/storage/s3";

export const metadata: Metadata = { title: "Edit kit" };

export default async function EditKitPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const actor = await getWebActor();
  const path = `/kits/${slug}/edit`;
  if (!actor) redirect(`/?signin=1&next=${encodeURIComponent(path)}`);
  const db = getDb();
  let kit: Awaited<ReturnType<typeof getKit>>;
  try {
    kit = await getKit(db, getStorage(), actor, slug);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
  // The page only picks what to show. The service checks the owner on every change.
  if (actor.userId !== kit.ownerId && actor.role !== "admin") {
    redirect(`/kits/${kit.slug}`);
  }
  // A kit holds only models of its owner, so only the owner gets the picker.
  const isOwner = actor.userId === kit.ownerId;
  const page = isOwner
    ? await listMyModels(db, actor, { limit: 100 })
    : { items: [] };
  const memberIds = new Set(kit.members.map((m) => m.id));

  return (
    <div className="flex flex-col gap-8 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Edit kit</h1>
        <Link href={`/kits/${kit.slug}`} className="text-sm underline">
          View kit
        </Link>
      </div>
      <KitForm
        existing={{
          slug: kit.slug,
          title: kit.title,
          description: kit.description,
          visibility: kit.visibility,
        }}
      />
      <KitMembers
        slug={kit.slug}
        members={kit.members.map((m) => ({ id: m.id, title: m.title }))}
        addable={page.items
          .filter((m) => m.status === "ready" && !memberIds.has(m.id))
          .map((m) => ({ id: m.id, title: m.title }))}
      />
    </div>
  );
}
