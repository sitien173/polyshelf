import type { ReactNode } from "react";

/**
 * Renders a plain snippet with `<mark>` elements for the `[start, end)` ranges.
 * It builds React nodes, so the snippet text is never parsed as HTML.
 */
export function HighlightedText({
  text,
  ranges,
  className,
}: {
  text: string;
  ranges: [number, number][];
  className?: string;
}) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (start < cursor || end <= start || end > text.length) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark
        key={start}
        className="rounded-sm bg-primary/25 px-0.5 text-foreground"
      >
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return (
    <p className={className} data-testid="search-snippet">
      {parts}
    </p>
  );
}
