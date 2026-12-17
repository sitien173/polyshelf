"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  cancelRequestAction,
  claimRequestAction,
  fulfillRequestAction,
} from "@/app/(site)/requests/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type RequestView = {
  id: string;
  title: string;
  prompt: string;
  status: "open" | "claimed" | "fulfilled" | "cancelled";
  requesterId: string;
  claimedBy: string | null;
  fulfilledModelId: string | null;
  categoryName: string | null;
  createdAt: string;
  /** Set only when the viewer may read the note. */
  note: string | null;
  images: { id: string; url: string }[];
};

const STATUSES = ["open", "claimed", "fulfilled", "cancelled"] as const;

const SELECT_CLASS =
  "h-8 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function RequestItem({
  request,
  userId,
  isAdmin,
  readyModels,
}: {
  request: RequestView;
  userId: string;
  isAdmin: boolean;
  readyModels: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelId, setModelId] = useState(readyModels[0]?.id ?? "");
  const isRequester = request.requesterId === userId;
  const canFulfill =
    request.status === "claimed" && (request.claimedBy === userId || isAdmin);
  const canCancel =
    (request.status === "open" || request.status === "claimed") &&
    (isRequester || isAdmin);

  async function act(work: () => Promise<{ ok: boolean; message?: string }>) {
    setPending(true);
    setError(null);
    const result = await work();
    setPending(false);
    if (!result.ok) setError(result.message ?? "The action failed.");
    else router.refresh();
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{request.title}</h3>
        <Badge variant="secondary">{request.status}</Badge>
      </div>
      {request.prompt ? (
        <p className="text-sm whitespace-pre-wrap text-muted-foreground">
          {request.prompt}
        </p>
      ) : null}
      {request.images.length > 0 ? (
        <ul
          aria-label={`Images for ${request.title}`}
          className="flex flex-wrap gap-2"
        >
          {request.images.map((image, index) => (
            <li key={image.id}>
              <a
                href={image.url}
                target="_blank"
                rel="noreferrer"
                className="relative block size-20 overflow-hidden rounded-lg border bg-background"
              >
                <Image
                  src={image.url}
                  alt={`Reference image ${index + 1} for ${request.title}`}
                  fill
                  unoptimized
                  sizes="80px"
                  className="object-cover"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {request.note ? (
        <p className="rounded-lg border bg-background p-2 text-sm whitespace-pre-wrap">
          <span className="font-medium">Private note: </span>
          {request.note}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {isRequester ? "Your request" : "Community request"}
        {request.categoryName ? ` · ${request.categoryName}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {request.status === "open" ? (
          <Button
            size="sm"
            disabled={pending}
            onClick={() => act(() => claimRequestAction(request.id))}
          >
            Claim
          </Button>
        ) : null}
        {canFulfill ? (
          readyModels.length > 0 ? (
            <>
              <select
                className={SELECT_CLASS}
                aria-label="Model to fulfill with"
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
              >
                {readyModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                disabled={pending || !modelId}
                onClick={() =>
                  act(() => fulfillRequestAction(request.id, modelId))
                }
              >
                Fulfill
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Upload a model first. Then you can fulfill this request with it.
            </p>
          )
        ) : null}
        {canCancel ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => act(() => cancelRequestAction(request.id))}
          >
            Cancel request
          </Button>
        ) : null}
        {request.status === "fulfilled" && request.fulfilledModelId ? (
          <Link
            href={`/models/${request.fulfilledModelId}`}
            className="text-sm font-medium underline"
          >
            View model
          </Link>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** With `filterStatus` set, the list shows a status filter that changes the page URL. */
export function RequestList({
  requests,
  userId,
  isAdmin,
  readyModels,
  filterStatus,
  showFilter = false,
}: {
  requests: RequestView[];
  userId: string;
  isAdmin: boolean;
  readyModels: { id: string; title: string }[];
  filterStatus?: string;
  showFilter?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <div className="flex flex-col gap-4">
      {showFilter ? (
        <label className="flex w-fit flex-col gap-1.5 text-sm font-medium">
          Status
          <select
            className={SELECT_CLASS}
            value={filterStatus ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              router.replace(value ? `${pathname}?status=${value}` : pathname);
            }}
          >
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {requests.length === 0 ? (
        <p className="text-sm text-muted-foreground">No requests here yet.</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Requests">
          {requests.map((request) => (
            <RequestItem
              key={request.id}
              request={request}
              userId={userId}
              isAdmin={isAdmin}
              readyModels={readyModels}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
