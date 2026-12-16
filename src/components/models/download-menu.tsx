"use client";

import { ChevronDown, Download } from "lucide-react";
import { useState, useTransition } from "react";
import { downloadAction } from "@/app/(site)/models/[slug]/actions";
import { SignInDialog } from "@/components/site/sign-in-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { fileKind } from "@/server/db/schema";
import { formatBytes } from "./model-info";

type FileKind = (typeof fileKind.enumValues)[number];

const MESSAGES: Record<string, string> = {
  unauthorized: "Sign in to download.",
  rate_limited: "Too many downloads. Try again in a minute.",
  not_found: "This file is no longer available.",
};

export function DownloadMenu({
  modelId,
  slug,
  files,
  signedIn,
}: {
  modelId: string;
  slug: string;
  files: { kind: FileKind; sizeBytes: number | null }[];
  signedIn: boolean;
}) {
  const [signInOpen, setSignInOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function download(kind: FileKind) {
    setError(null);
    startTransition(async () => {
      const result = await downloadAction(modelId, kind);
      if ("url" in result) window.location.assign(result.url);
      else
        setError(MESSAGES[result.error] ?? "The download failed. Try again.");
    });
  }

  if (!signedIn) {
    return (
      <>
        <Button
          size="lg"
          className="h-10 w-full"
          onClick={() => setSignInOpen(true)}
        >
          <Download aria-hidden="true" />
          Download
        </Button>
        <SignInDialog
          open={signInOpen}
          onOpenChange={setSignInOpen}
          reason="Sign in to download this model."
          next={`/models/${slug}`}
        />
      </>
    );
  }

  if (files.length === 0) {
    return (
      <Button size="lg" className="h-10 w-full" disabled>
        <Download aria-hidden="true" />
        No files available
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button size="lg" className="h-10 w-full" disabled={pending} />
          }
        >
          <Download aria-hidden="true" />
          Download
          <ChevronDown aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {files.map((file) => (
            <DropdownMenuItem
              key={file.kind}
              onClick={() => download(file.kind)}
            >
              <span className="font-medium">{file.kind.toUpperCase()}</span>
              <span className="ml-auto text-muted-foreground">
                {formatBytes(file.sizeBytes)}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
