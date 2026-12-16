"use client";

import { Flag } from "lucide-react";
import { type FormEvent, useState, useTransition } from "react";
import { reportAction } from "@/app/(site)/models/[slug]/actions";
import { SignInDialog } from "@/components/site/sign-in-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const REASONS = [
  ["copyright", "Copyright"],
  ["illegal", "Illegal content"],
  ["offensive", "Offensive content"],
  ["spam", "Spam"],
  ["other", "Other"],
] as const;

const FIELD_CLASS =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function ReportDialog({
  modelId,
  slug,
  signedIn,
}: {
  modelId: string;
  slug: string;
  signedIn: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onOpenChange(value: boolean) {
    setOpen(value);
    if (!value) {
      setDone(false);
      setError(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = form.get("reason") as (typeof REASONS)[number][0];
    const details = String(form.get("details") ?? "").trim();
    setError(null);
    startTransition(async () => {
      const result = await reportAction(modelId, {
        reason,
        details: details || undefined,
      });
      if ("ok" in result) setDone(true);
      else
        setError(
          result.error === "rate_limited"
            ? "Too many reports. Try again later."
            : "The report failed. Try again.",
        );
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Flag aria-hidden="true" />
        Report
      </Button>
      {signedIn ? (
        <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Report this model</DialogTitle>
              <DialogDescription>
                An admin reviews each report.
              </DialogDescription>
            </DialogHeader>
            {done ? (
              <p role="status">Report sent. Thank you.</p>
            ) : (
              <form onSubmit={submit} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                  Reason
                  <select name="reason" required className={FIELD_CLASS}>
                    {REASONS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                  Details (optional)
                  <textarea
                    name="details"
                    rows={4}
                    maxLength={2000}
                    className={FIELD_CLASS}
                  />
                </label>
                {error ? (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                ) : null}
                <Button type="submit" disabled={pending}>
                  Submit report
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>
      ) : (
        <SignInDialog
          open={open}
          onOpenChange={onOpenChange}
          reason="Sign in to report a model."
          next={`/models/${slug}`}
        />
      )}
    </>
  );
}
