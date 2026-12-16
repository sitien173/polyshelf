import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ModelForm } from "@/components/upload/model-form";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCategories } from "@/server/services/categories";

export const metadata: Metadata = { title: "Upload a model" };

export default async function UploadPage() {
  const actor = await getWebActor();
  if (!actor) redirect(`/?signin=1&next=${encodeURIComponent("/upload")}`);
  const categories = await listCategories(getDb());

  return (
    <div className="flex flex-col gap-6 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">Upload a model</h1>
      <ModelForm mode="create" categories={categories.map((c) => c.name)} />
    </div>
  );
}
