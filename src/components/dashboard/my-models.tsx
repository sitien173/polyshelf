"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteModelAction } from "@/app/(site)/dashboard/actions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type MyModel = {
  id: string;
  slug: string;
  title: string;
  status: string;
  visibility: string;
  updatedAt: string;
};

export function MyModels({ models }: { models: MyModel[] }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<MyModel | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!deleting) return;
    const result = await deleteModelAction(deleting.id);
    setDeleting(null);
    if (!result.ok) setError(result.message);
    else router.refresh();
  }

  if (models.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You have no models yet.{" "}
        <Link href="/upload" className="font-medium underline">
          Upload your first model
        </Link>
        .
      </p>
    );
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
                Title
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Visibility
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Updated
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.id} className="border-t">
                <td className="px-3 py-2">
                  <Link href={`/models/${m.slug}`} className="hover:underline">
                    {m.title}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  <Badge variant="secondary">{m.status}</Badge>
                </td>
                <td className="px-3 py-2">{m.visibility}</td>
                <td className="px-3 py-2">
                  {new Date(m.updatedAt).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                  })}
                </td>
                <td className="px-3 py-2">
                  <div className="flex justify-end gap-1">
                    <Link
                      href={`/models/${m.slug}/edit`}
                      aria-label={`Edit ${m.title}`}
                      className={cn(
                        buttonVariants({ variant: "ghost", size: "sm" }),
                      )}
                    >
                      <Pencil aria-hidden="true" />
                      Edit
                    </Link>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${m.title}`}
                      onClick={() => setDeleting(m)}
                    >
                      <Trash2 aria-hidden="true" />
                      Delete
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
              {deleting?.title} leaves the library and its page. You cannot undo
              this here.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep model
            </Button>
            <Button variant="destructive" onClick={remove}>
              Delete model
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
