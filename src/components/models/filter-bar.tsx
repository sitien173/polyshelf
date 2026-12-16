import { Button } from "@/components/ui/button";

const SELECT_CLASS =
  "h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

type Option = { value: string; label: string };

/** A plain GET form, so it works without JavaScript. */
export function FilterBar({
  action,
  q,
  categories,
  tags,
  category,
  tag,
  sort,
  sortLocked = false,
}: {
  action: string;
  q?: string;
  categories?: Option[];
  tags?: Option[];
  category?: string;
  tag?: string;
  sort: "newest" | "downloads";
  sortLocked?: boolean;
}) {
  return (
    <form
      action={action}
      className="flex flex-wrap items-end gap-3"
      aria-label="Filter models"
    >
      {q ? <input type="hidden" name="q" value={q} /> : null}
      {categories ? (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Category
          <select
            name="category"
            defaultValue={category ?? ""}
            className={SELECT_CLASS}
          >
            <option value="">All categories</option>
            {categories.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {tags ? (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Tag
          <select name="tag" defaultValue={tag ?? ""} className={SELECT_CLASS}>
            <option value="">All tags</option>
            {tags.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Sort
        <select
          name="sort"
          defaultValue={sortLocked ? "relevance" : sort}
          disabled={sortLocked}
          className={SELECT_CLASS}
        >
          {sortLocked ? <option value="relevance">Relevance</option> : null}
          <option value="newest">Newest</option>
          <option value="downloads">Most downloaded</option>
        </select>
      </label>
      <Button type="submit" variant="secondary" className="h-9">
        Apply
      </Button>
    </form>
  );
}
