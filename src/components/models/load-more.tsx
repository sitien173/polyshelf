"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ModelCard as ModelCardData } from "@/server/services/models";
import { ModelGrid } from "./model-grid";

type PageResponse = { items: ModelCardData[]; nextCursor: string | null };

/** Fetches the next page from the public REST API with the cursor. */
export function LoadMore({
  endpoint,
  params,
  initialCursor,
}: {
  endpoint: "models" | "search";
  params: Record<string, string>;
  initialCursor: string | null;
}) {
  const [items, setItems] = useState<ModelCardData[]>([]);
  const [cursor, setCursor] = useState(initialCursor);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (!cursor) return;
    setPending(true);
    setError(null);
    try {
      const query = new URLSearchParams({ ...params, cursor });
      const path = endpoint === "search" ? "models/search" : "models";
      const response = await fetch(`/api/v1/${path}?${query}`);
      if (!response.ok) throw new Error(String(response.status));
      const page = (await response.json()) as PageResponse;
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setError("Could not load more models. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {items.length > 0 ? (
        <div className="mt-4">
          <ModelGrid models={items} />
        </div>
      ) : null}
      <div className="mt-8 flex flex-col items-center gap-2" aria-live="polite">
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {cursor ? (
          <Button
            variant="outline"
            size="lg"
            disabled={pending}
            onClick={loadMore}
          >
            {pending ? "Loading" : "Load more"}
          </Button>
        ) : null}
      </div>
    </>
  );
}
