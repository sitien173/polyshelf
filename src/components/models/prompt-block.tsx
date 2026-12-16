"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const RESET_MS = 2000;

export function PromptBlock({ prompt }: { prompt: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), RESET_MS);
  }

  return (
    <section aria-labelledby="prompt-heading" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 id="prompt-heading" className="text-sm font-medium">
          Prompt
        </h2>
        <Button variant="ghost" size="sm" onClick={copy}>
          {state === "copied" ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          {state === "copied"
            ? "Copied"
            : state === "failed"
              ? "Copy failed"
              : "Copy prompt"}
        </Button>
      </div>
      <p
        className="rounded-lg border bg-card p-3 text-sm leading-relaxed text-muted-foreground"
        data-testid="prompt-text"
      >
        {prompt}
      </p>
    </section>
  );
}
