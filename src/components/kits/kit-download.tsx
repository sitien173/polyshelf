"use client";

import { Download } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { getKitDownloadAction } from "@/app/(site)/kits/actions";
import { Button } from "@/components/ui/button";

const POLL_MS = 5000;

/** Asks for the ZIP. While the server builds it, the button asks again every 5 seconds. */
export function KitDownload({ slug }: { slug: string }) {
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A response counts only for the generation that asked. An unmount ends it.
  // The kit page keys this component by slug, so a slug change is an unmount.
  const generation = useRef(0);

  // A layout effect cleanup runs during the unmount, before any later task.
  useLayoutEffect(
    () => () => {
      generation.current += 1;
      clearTimeout(timer.current);
    },
    [],
  );

  async function request() {
    const mine = generation.current;
    setError(null);
    setBuilding(true);
    let result: Awaited<ReturnType<typeof getKitDownloadAction>>;
    try {
      result = await getKitDownloadAction(slug);
    } catch {
      if (mine !== generation.current) return;
      setBuilding(false);
      setError("The download failed. Try again.");
      return;
    }
    if (mine !== generation.current) return;
    if (!result.ok) {
      setBuilding(false);
      setError(result.message);
    } else if (result.data.status === "building") {
      timer.current = setTimeout(request, POLL_MS);
    } else if (result.data.status === "failed") {
      setBuilding(false);
      setError(result.data.reason);
    } else {
      setBuilding(false);
      window.location.assign(result.data.url);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button disabled={building} onClick={request}>
          <Download aria-hidden="true" />
          Download ZIP
        </Button>
      </div>
      {building ? (
        <p role="status" className="text-sm text-muted-foreground">
          Preparing ZIP. The download starts when it is ready.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
