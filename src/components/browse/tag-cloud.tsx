import Link from "next/link";
import { cn } from "@/lib/utils";

export const CHIP_CLASS =
  "inline-flex items-center gap-1.5 rounded-full border bg-card px-3.5 py-1.5 text-sm outline-none transition-colors duration-150 ease-out hover:border-primary/60 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50";

export function TagCloud({
  tags,
  showCount = true,
  className,
  label = "Tags",
}: {
  tags: { slug: string; name: string; modelCount: number }[];
  showCount?: boolean;
  className?: string;
  label?: string;
}) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {tags.map((tag) => (
        <li key={tag.slug}>
          <Link href={`/tag/${tag.slug}`} className={CHIP_CLASS}>
            {tag.name}
            {showCount ? (
              <span className="text-xs text-muted-foreground">
                {tag.modelCount}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
