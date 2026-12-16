"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { mergeCategoriesAction } from "@/app/(site)/admin/actions";
import { Button } from "@/components/ui/button";

export type AdminCategory = { id: string; name: string; modelCount: number };

const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function CategoryMerge({ categories }: { categories: AdminCategory[] }) {
  const router = useRouter();
  const [from, setFrom] = useState("");
  const [into, setInto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function merge() {
    const result = await mergeCategoriesAction(from, into);
    setError(result.ok ? null : result.message);
    setNotice(result.ok ? "Categories merged." : null);
    if (result.ok) {
      setFrom("");
      setInto("");
      router.refresh();
    }
  }

  const options = categories.map((c) => (
    <option key={c.id} value={c.id}>
      {c.name} ({c.modelCount})
    </option>
  ));

  return (
    <div className="flex max-w-md flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Merge moves every model and request from the source category into the
        target category. The source category stays as an alias.
      </p>
      <label htmlFor="merge-from" className="text-sm font-medium">
        Source category
      </label>
      <select
        id="merge-from"
        className={SELECT_CLASS}
        value={from}
        onChange={(event) => setFrom(event.target.value)}
      >
        <option value="">Choose a category</option>
        {options}
      </select>
      <label htmlFor="merge-into" className="text-sm font-medium">
        Target category
      </label>
      <select
        id="merge-into"
        className={SELECT_CLASS}
        value={into}
        onChange={(event) => setInto(event.target.value)}
      >
        <option value="">Choose a category</option>
        {options}
      </select>
      <div>
        <Button disabled={!from || !into || from === into} onClick={merge}>
          Merge categories
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
