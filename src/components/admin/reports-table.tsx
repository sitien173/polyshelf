"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  type ActionResult,
  resolveReportAction,
  setModelHiddenAction,
} from "@/app/(site)/admin/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type AdminReport = {
  id: string;
  modelSlug: string;
  modelTitle: string;
  reason: string;
  details: string;
};

function useAction() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  async function perform(work: Promise<ActionResult<null>>, done?: string) {
    const result = await work;
    setError(result.ok ? null : result.message);
    setNotice(result.ok ? (done ?? null) : null);
    if (result.ok) router.refresh();
  }
  return { error, notice, perform };
}

export function ReportsTable({ reports }: { reports: AdminReport[] }) {
  const { error, perform } = useAction();
  const [deleting, setDeleting] = useState<AdminReport | null>(null);

  if (reports.length === 0) {
    return <p className="text-sm text-muted-foreground">No open reports.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Model
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Reason
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Details
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-2">
                  <Link
                    href={`/models/${r.modelSlug}`}
                    className="hover:underline"
                  >
                    {r.modelTitle}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <Badge variant="secondary">{r.reason}</Badge>
                </td>
                <td className="max-w-xs truncate px-3 py-2">{r.details}</td>
                <td className="px-3 py-2">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hide ${r.modelTitle}`}
                      onClick={() => perform(resolveReportAction(r.id, "hide"))}
                    >
                      Hide
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${r.modelTitle}`}
                      onClick={() => setDeleting(r)}
                    >
                      Delete
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Dismiss report for ${r.modelTitle}`}
                      onClick={() =>
                        perform(resolveReportAction(r.id, "dismiss"))
                      }
                    >
                      Dismiss
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this model?</DialogTitle>
            <DialogDescription>
              {deleting?.modelTitle} is removed from the library and the report
              is closed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!deleting) return;
                const target = deleting;
                setDeleting(null);
                await perform(resolveReportAction(target.id, "delete"));
              }}
            >
              Delete model
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ModelVisibility() {
  const { error, notice, perform } = useAction();
  const [slug, setSlug] = useState("");

  return (
    <div className="flex max-w-md flex-col gap-3">
      <label htmlFor="admin-model-slug" className="text-sm font-medium">
        Model slug
      </label>
      <Input
        id="admin-model-slug"
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        placeholder="chair-1a2b3c4d"
      />
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={!slug.trim()}
          onClick={() =>
            perform(setModelHiddenAction(slug, true), "Model hidden.")
          }
        >
          Hide model
        </Button>
        <Button
          variant="outline"
          disabled={!slug.trim()}
          onClick={() =>
            perform(setModelHiddenAction(slug, false), "Model unhidden.")
          }
        >
          Unhide model
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
