"use client";

import { LogOut, Upload, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { cn } from "@/lib/utils";
import { SignInDialog } from "./sign-in-dialog";

export type MenuUser = { name: string; email: string; isAdmin: boolean };

export function UserMenu({ user }: { user: MenuUser | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string | undefined>();
  const wantsSignIn = params.get("signin") === "1";
  const next = safeNext(params.get("next") ?? pathname);

  useEffect(() => {
    if (wantsSignIn && !user) setOpen(true);
  }, [wantsSignIn, user]);

  function onOpenChange(value: boolean) {
    setOpen(value);
    if (!value && wantsSignIn) {
      const rest = new URLSearchParams(params);
      rest.delete("signin");
      rest.delete("next");
      const query = rest.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
    }
    if (!value) setReason(undefined);
  }

  if (!user) {
    return (
      <>
        <Button
          variant="outline"
          onClick={() => {
            setReason("Sign in to upload models.");
            setOpen(true);
          }}
        >
          <Upload aria-hidden="true" />
          Upload
        </Button>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Sign in
        </Button>
        <SignInDialog
          open={open}
          onOpenChange={onOpenChange}
          reason={reason}
          next={next}
        />
      </>
    );
  }

  return (
    <>
      <Link
        href="/upload"
        className={cn(buttonVariants({ variant: "outline" }))}
      >
        <Upload aria-hidden="true" />
        Upload
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="secondary" size="icon" />}
          aria-label={`Account menu for ${user.name}`}
        >
          <UserRound aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {/* Base UI requires GroupLabel inside a Group (error #31). */}
          <DropdownMenuGroup>
            <DropdownMenuLabel className="truncate">
              {user.email}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/dashboard" />}>
            My models
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/collections" />}>
            My collections
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/kits" />}>
            Kits
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/requests" />}>
            Requests
          </DropdownMenuItem>
          {user.isAdmin ? (
            <DropdownMenuItem render={<Link href="/admin" />}>
              Admin
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onClick={async () => {
              await authClient.signOut();
              router.refresh();
            }}
          >
            <LogOut aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
