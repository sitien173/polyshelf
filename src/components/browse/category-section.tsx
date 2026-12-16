import Link from "next/link";

export function CategorySection({
  categories,
}: {
  categories: { slug: string; name: string; modelCount: number }[];
}) {
  return (
    <ul
      aria-label="Categories"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
    >
      {categories.map((category) => (
        <li key={category.slug}>
          <Link
            href={`/category/${category.slug}`}
            className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 text-sm outline-none transition-colors duration-150 ease-out hover:border-primary/60 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="font-medium">{category.name}</span>
            <span className="text-xs text-muted-foreground">
              {category.modelCount}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
