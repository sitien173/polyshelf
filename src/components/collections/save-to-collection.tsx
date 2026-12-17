"use client";

import { FolderPlus } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  addCollectionModelsAction,
  createCollectionAction,
  removeCollectionModelsAction,
} from "@/app/(site)/collections/actions";
import { SignInDialog } from "@/components/site/sign-in-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Entry = { id: string; name: string; contains: boolean };

export function SaveToCollection({
  modelId,
  slug,
  signedIn,
  collections,
}: {
  modelId: string;
  slug: string;
  signedIn: boolean;
  collections: Entry[];
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState(collections);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(entry: Entry, contains: boolean) {
    setPending(true);
    setError(null);
    const result = contains
      ? await addCollectionModelsAction(entry.id, [modelId])
      : await removeCollectionModelsAction(entry.id, [modelId]);
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setEntries((list) =>
      list.map((e) => (e.id === entry.id ? { ...e, contains } : e)),
    );
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "");
    setPending(true);
    setError(null);
    // The service makes a new collection private.
    const result = await createCollectionAction({ name, models: [modelId] });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const created = result.data;
    setEntries((list) => [
      ...list,
      { id: created.id, name: created.name, contains: true },
    ]);
    form.reset();
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FolderPlus aria-hidden="true" />
        Save to collection
      </Button>
      {signedIn ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Save to collection</DialogTitle>
              <DialogDescription>
                A new collection is private until you change it.
              </DialogDescription>
            </DialogHeader>
            {entries.length > 0 ? (
              <ul
                aria-label="Your collections"
                className="flex max-h-60 flex-col gap-1.5 overflow-y-auto"
              >
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={entry.contains}
                        disabled={pending}
                        onChange={(event) =>
                          toggle(entry, event.target.checked)
                        }
                      />
                      {entry.name}
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
            <form onSubmit={create} className="flex flex-col gap-2">
              <label htmlFor="save-new-collection" className="text-sm">
                New collection name
              </label>
              <div className="flex gap-2">
                <Input
                  id="save-new-collection"
                  name="name"
                  required
                  maxLength={120}
                />
                <Button type="submit" disabled={pending}>
                  Create and save
                </Button>
              </div>
            </form>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </DialogContent>
        </Dialog>
      ) : (
        <SignInDialog
          open={open}
          onOpenChange={setOpen}
          reason="Sign in to save models to a collection."
          next={`/models/${slug}`}
        />
      )}
    </>
  );
}
