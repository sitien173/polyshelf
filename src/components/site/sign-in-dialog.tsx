"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";

export function SignInDialog({
  open,
  onOpenChange,
  reason,
  next,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: string;
  next?: string;
}) {
  const [pending, setPending] = useState(false);

  async function signIn() {
    setPending(true);
    try {
      await authClient.signIn.social({
        provider: "google",
        callbackURL: safeNext(next),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in</DialogTitle>
          <DialogDescription>
            {reason ?? "Sign in to upload models and manage your library."}
          </DialogDescription>
        </DialogHeader>
        <Button
          size="lg"
          className="h-10 w-full"
          disabled={pending}
          onClick={signIn}
        >
          Continue with Google
        </Button>
      </DialogContent>
    </Dialog>
  );
}
