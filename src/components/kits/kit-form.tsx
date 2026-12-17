"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import {
  createKitAction,
  deleteKitAction,
  updateKitAction,
} from "@/app/(site)/kits/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const TEXTAREA_CLASS =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Existing = {
  slug: string;
  title: string;
  description: string;
  visibility: "public" | "unlisted";
};

/** Without `existing` the form creates a kit and lists the models to start with. */
export function KitForm({
  existing,
  models = [],
}: {
  existing?: Existing;
  models?: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = {
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      visibility: form.get("visibility") === "unlisted" ? "unlisted" : "public",
    };
    setPending(true);
    setError(null);
    const result = existing
      ? await updateKitAction(existing.slug, fields)
      : await createKitAction({
          ...fields,
          models: form.getAll("models").map(String),
        });
    if (!result.ok) {
      setPending(false);
      setError(result.message);
      return;
    }
    router.push(`/kits/${result.data.slug}`);
    router.refresh();
  }

  async function onDelete() {
    if (!existing || !window.confirm("Delete this kit?")) return;
    setPending(true);
    setError(null);
    const result = await deleteKitAction(existing.slug);
    if (!result.ok) {
      setPending(false);
      setError(result.message);
      return;
    }
    router.push("/kits");
    router.refresh();
  }

  return (
    <form
      onSubmit={onSubmit}
      aria-labelledby="kit-form-heading"
      className="flex max-w-xl flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <h2 id="kit-form-heading" className="text-lg font-semibold">
        {existing ? "Kit details" : "New kit"}
      </h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="kit-title" className="text-sm font-medium">
          Kit title
        </label>
        <Input
          id="kit-title"
          name="title"
          required
          maxLength={120}
          defaultValue={existing?.title}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="kit-description" className="text-sm font-medium">
          Description
        </label>
        <textarea
          id="kit-description"
          name="description"
          rows={3}
          maxLength={2000}
          className={TEXTAREA_CLASS}
          defaultValue={existing?.description}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="kit-visibility" className="text-sm font-medium">
          Visibility
        </label>
        <select
          id="kit-visibility"
          name="visibility"
          defaultValue={existing?.visibility ?? "public"}
          className="h-8 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="public">Public</option>
          <option value="unlisted">Unlisted</option>
        </select>
      </div>
      {existing ? null : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Models</legend>
          {models.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No models to add yet.
            </p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
              {models.map((m) => (
                <li key={m.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="models" value={m.id} />
                    {m.title}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="lg" className="h-9" disabled={pending}>
          {existing ? "Save kit" : "Create kit"}
        </Button>
        {existing ? (
          <Button
            type="button"
            size="lg"
            variant="destructive"
            className="h-9"
            disabled={pending}
            onClick={onDelete}
          >
            Delete kit
          </Button>
        ) : null}
      </div>
    </form>
  );
}
