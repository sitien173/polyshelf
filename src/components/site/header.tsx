import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { getAuth } from "@/server/auth/auth";
import logoMark from "./logo-mark.png";
import { SearchBox } from "./search-box";
import { UserMenu } from "./user-menu";

export async function Header() {
  // One session read gives the menu data. The menu grants no access, so no actor lookup is needed.
  // Reading the request headers first makes the page dynamic, so the build never reads the environment.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  const user =
    session && !session.user.banned
      ? {
          name: session.user.name,
          email: session.user.email,
          isAdmin: session.user.role === "admin",
        }
      : null;

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-(--container-page) items-center gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md text-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Image
            src={logoMark}
            alt=""
            width={32}
            height={32}
            className="rounded-md"
          />
          Polyshelf
        </Link>
        <nav aria-label="Main" className="hidden sm:block">
          <Link
            href="/kits"
            className="rounded-md px-2 py-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Kits
          </Link>
        </nav>
        <div className="hidden max-w-xl flex-1 sm:block">
          <SearchBox />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Suspense fallback={null}>
            <UserMenu user={user} />
          </Suspense>
        </div>
      </div>
      <div className="flex flex-col gap-2 px-4 pb-3 sm:hidden">
        <Link
          href="/kits"
          className="w-fit rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Kits
        </Link>
        <SearchBox />
      </div>
    </header>
  );
}
