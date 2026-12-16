import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <section className="flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">
        The page you asked for does not exist.
      </p>
      <Link href="/" className={buttonVariants()}>
        Back to the library
      </Link>
    </section>
  );
}
