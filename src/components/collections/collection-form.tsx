"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import {
  createCollectionAction,
  deleteCollectionAction,
  removeCollectionModelsAction,
  updateCollectionAction,
} from "@/app/(site)/collections/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const TEXTAREA_CLASS =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Visibility = "public" | "unlisted" | "private";

/** Without `existing` the form creates a private collection unless the user picks another visibility. */
export function CollectionForm({
  existing,
}: {
  existing?: {
    id: string;
    name: string;
    description: string;
    visibility: Visibility;
  };
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // React clears `currentTarget` after the first await, so keep the element.
    const element = event.currentTarget;
    const form = new FormData(element);
    const fields = {
      name: String(form.get("name") ?? ""),
      description: String(form.get("description") ?? ""),
      visibility: String(form.get("visibility") ?? "private"),
    };
    setPending(true);
    setError(null);
    const result = existing
      ? await updateCollectionAction(existing.id, fields)
      : await createCollectionAction(fields);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    if (!existing) element.reset();
    router.refresh();
  }

  async function onDelete() {
    if (!existing || !window.confirm("Delete this collection?")) return;
    setPending(true);
    setError(null);
    const result = await deleteCollectionAction(existing.id);
    if (!result.ok) {
      setPending(false);
      setError(result.message);
      return;
    }
    router.push("/collections");
    router.refresh();
  }

  const prefix = existing ? "edit-collection" : "new-collection";
  return (
    <form
      onSubmit={onSubmit}
      aria-labelledby={`${prefix}-heading`}
      className="flex max-w-xl flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <h2 id={`${prefix}-heading`} className="text-lg font-semibold">
        {existing ? "Collection details" : "New collection"}
      </h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${prefix}-name`} className="text-sm font-medium">
          Collection name
        </label>
        <Input
          id={`${prefix}-name`}
          name="name"
          required
          maxLength={120}
          defaultValue={existing?.name}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`${prefix}-description`}
          className="text-sm font-medium"
        >
          Description
        </label>
        <textarea
          id={`${prefix}-description`}
          name="description"
          rows={3}
          maxLength={2000}
          className={TEXTAREA_CLASS}
          defaultValue={existing?.description}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${prefix}-visibility`} className="text-sm font-medium">
          Visibility
        </label>
        <select
          id={`${prefix}-visibility`}
          name="visibility"
          defaultValue={existing?.visibility ?? "private"}
          className="h-8 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="private">Private</option>
          <option value="unlisted">Unlisted</option>
          <option value="public">Public</option>
        </select>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="lg" className="h-9" disabled={pending}>
          {existing ? "Save collection" : "Create collection"}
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
            Delete collection
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Removes one model from a collection that the user owns. */
export function RemoveFromCollection({
  collectionId,
  modelId,
  title,
}: {
  collectionId: string;
  modelId: string;
  title: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    const result = await removeCollectionModelsAction(collectionId, [modelId]);
    setPending(false);
    if (!result.ok) setError(result.message);
    else router.refresh();
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label={`Remove ${title} from the collection`}
        onClick={onClick}
      >
        Remove
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </>
  );
}
