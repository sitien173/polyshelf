import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ModelForm } from "@/components/upload/model-form";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";
import { AppError } from "@/server/services/errors";
import { canManage, getModel } from "@/server/services/models";

export const metadata: Metadata = { title: "Edit model" };

export default async function EditModelPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const actor = await getWebActor();
  if (!actor) {
    redirect(`/?signin=1&next=${encodeURIComponent(`/models/${slug}/edit`)}`);
  }
  const db = getDb();
  let model: Awaited<ReturnType<typeof getModel>>;
  try {
    model = await getModel(db, actor, slug);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
  // A model of another user looks the same as a missing model.
  if (!canManage(actor, model.owner.id)) notFound();
  const categories = await listCategories(db);

  return (
    <div className="flex flex-col gap-6 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Edit model</h1>
      <ModelForm
        mode="edit"
        categories={categories.map((c) => c.name)}
        initial={{
          id: model.id,
          slug: model.slug,
          values: {
            title: model.title,
            category: model.category?.name ?? "",
            tags: model.tags.map((t) => t.name),
            description: model.description,
            prompt: model.prompt,
            notes: model.notes,
            license: model.license,
            visibility: model.visibility,
          },
          images: model.media
            .filter(
              (m) => m.status === "ready" && m.url && m.role !== "thumbnail",
            )
            .map((m, i) => ({
              id: m.id,
              url: m.url as string,
              label: `Reference image ${i + 1}`,
            })),
          files: model.files.map((f) => ({ kind: f.kind, status: f.status })),
        }}
      />
    </div>
  );
}
