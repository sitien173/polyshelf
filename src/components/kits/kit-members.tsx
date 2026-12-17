"use client";

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addKitModelsAction,
  removeKitModelsAction,
  reorderKitModelsAction,
} from "@/app/(site)/kits/actions";
import { Button } from "@/components/ui/button";

type Member = { id: string; title: string };

/** Moves use buttons, not drag and drop, so a keyboard can reorder the kit. */
export function KitMembers({
  slug,
  members,
  addable,
}: {
  slug: string;
  members: Member[];
  addable: Member[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  // The options change after each add, so a stale choice falls back to the first option.
  const toAdd = addable.some((m) => m.id === chosen)
    ? chosen
    : (addable[0]?.id ?? "");

  async function act(work: () => Promise<{ ok: boolean; message?: string }>) {
    setPending(true);
    setError(null);
    const result = await work();
    setPending(false);
    if (!result.ok) setError(result.message ?? "The change failed.");
    else router.refresh();
  }

  function move(index: number, by: -1 | 1) {
    const ids = members.map((m) => m.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    return act(() => reorderKitModelsAction(slug, ids));
  }

  return (
    <section
      aria-labelledby="kit-members-heading"
      className="flex max-w-xl flex-col gap-3"
    >
      <h2 id="kit-members-heading" className="text-lg font-semibold">
        Models in this kit
      </h2>
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">This kit is empty.</p>
      ) : (
        <ol aria-label="Kit models" className="flex flex-col gap-2">
          {members.map((m, index) => (
            <li
              key={m.id}
              className="flex items-center justify-between gap-2 rounded-lg border bg-card p-2 text-sm"
            >
              <span className="truncate">{m.title}</span>
              <span className="flex shrink-0 gap-1">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={pending || index === 0}
                  aria-label={`Move ${m.title} up`}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={pending || index === members.length - 1}
                  aria-label={`Move ${m.title} down`}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={pending}
                  aria-label={`Remove ${m.title} from the kit`}
                  onClick={() => act(() => removeKitModelsAction(slug, [m.id]))}
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {addable.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Model to add"
            value={toAdd}
            onChange={(event) => setChosen(event.target.value)}
            className="h-8 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {addable.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            disabled={pending || !toAdd}
            onClick={() => act(() => addKitModelsAction(slug, [toAdd]))}
          >
            Add model
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
