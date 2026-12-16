import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-16 border-t">
      <div className="mx-auto flex max-w-(--container-page) flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted-foreground sm:px-6">
        <p>Polyshelf. A self-hosted collection of 3D models.</p>
        <nav aria-label="Footer" className="flex gap-4">
          <Link href="/" className="rounded-sm hover:text-foreground">
            Home
          </Link>
          <Link href="/search" className="rounded-sm hover:text-foreground">
            Search
          </Link>
          <Link
            href="/api/v1/openapi.json"
            className="rounded-sm hover:text-foreground"
          >
            API
          </Link>
          <Link href="/privacy" className="rounded-sm hover:text-foreground">
            Privacy
          </Link>
          <Link href="/terms" className="rounded-sm hover:text-foreground">
            Terms
          </Link>
        </nav>
      </div>
    </footer>
  );
}
