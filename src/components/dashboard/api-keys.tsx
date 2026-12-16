"use client";

import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type FieldErrors, type Resolver, useForm } from "react-hook-form";
import { z } from "zod";
import {
  createApiKeyAction,
  revokeApiKeyAction,
} from "@/app/(site)/dashboard/actions";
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

export type KeyRow = {
  id: string;
  name: string | null;
  start: string | null;
  permission: "read" | "read+write";
  createdAt: string;
  expiresAt: string | null;
};

const keyForm = z.object({
  name: z.string().trim().min(1).max(32),
  permission: z.enum(["read", "read+write"]),
  expires: z.string(),
});
type KeyForm = z.infer<typeof keyForm>;

const resolver: Resolver<KeyForm> = async (values) => {
  const parsed = keyForm.safeParse(values);
  if (parsed.success) return { values: parsed.data, errors: {} };
  const errors: Record<string, { type: string; message: string }> = {};
  for (const issue of parsed.error.issues) {
    errors[String(issue.path[0])] ??= {
      type: issue.code,
      message:
        issue.code === "too_big"
          ? "A key name has at most 32 characters."
          : "Enter a name for the key.",
    };
  }
  return { values: {}, errors: errors as FieldErrors<KeyForm> };
};

const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const PERMISSIONS = {
  read: "Read only",
  "read+write": "Read and write",
} as const;

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** The MCP client example holds a placeholder. The page never writes a real key into it. */
export function ApiKeys({ keys, mcpUrl }: { keys: KeyRow[]; mcpUrl: string }) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<KeyForm>({
    resolver,
    defaultValues: { name: "", permission: "read", expires: "90" },
  });
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [revoking, setRevoking] = useState<KeyRow | null>(null);

  const config = JSON.stringify(
    {
      mcpServers: {
        "model-library": {
          type: "http",
          url: mcpUrl,
          headers: { Authorization: "Bearer <YOUR_API_KEY>" },
        },
      },
    },
    null,
    2,
  );

  async function create(values: KeyForm) {
    setError(null);
    const result = await createApiKeyAction({
      name: values.name,
      permission: values.permission,
      expiresInDays: values.expires === "never" ? null : Number(values.expires),
    });
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setNewKey(result.data.key);
    setCopy("idle");
    reset({ name: "", permission: values.permission, expires: values.expires });
    router.refresh();
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(newKey ?? "");
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }

  async function revoke() {
    if (!revoking) return;
    const result = await revokeApiKeyAction(revoking.id);
    setRevoking(null);
    if (!result.ok) setError(result.message);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-8">
      <section
        aria-labelledby="new-key-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="new-key-heading" className="text-lg font-semibold">
          Create an API key
        </h2>
        <form
          noValidate
          onSubmit={handleSubmit(create)}
          className="grid max-w-3xl items-start gap-3 sm:grid-cols-[2fr_1.5fr_1fr_auto]"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-name" className="text-sm font-medium">
              Key name
            </label>
            <Input
              id="key-name"
              maxLength={32}
              aria-required="true"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "key-name-error" : undefined}
              {...register("name")}
            />
            {errors.name ? (
              <p id="key-name-error" className="text-sm text-destructive">
                {errors.name.message}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-permission" className="text-sm font-medium">
              Permission
            </label>
            <select
              id="key-permission"
              className={SELECT_CLASS}
              {...register("permission")}
            >
              <option value="read">Read only</option>
              <option value="read+write">Read and write</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="key-expires" className="text-sm font-medium">
              Expires
            </label>
            <select
              id="key-expires"
              className={SELECT_CLASS}
              {...register("expires")}
            >
              <option value="30">In 30 days</option>
              <option value="90">In 90 days</option>
              <option value="365">In 365 days</option>
              <option value="never">Never</option>
            </select>
          </div>
          <Button
            type="submit"
            size="lg"
            className="mt-[1.65rem] h-8"
            disabled={isSubmitting}
          >
            <KeyRound aria-hidden="true" />
            Create key
          </Button>
        </form>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="keys-heading" className="flex flex-col gap-3">
        <h2 id="keys-heading" className="text-lg font-semibold">
          Your keys
        </h2>
        {keys.length === 0 ? (
          <p className="text-sm text-muted-foreground">No API keys yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Key starts with
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Permission
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Created
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Expires
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {keys.map((key) => (
                  <tr key={key.id} className="border-t">
                    <td className="px-3 py-2">{key.name ?? "Unnamed"}</td>
                    <td className="px-3 py-2">
                      <code data-testid="key-prefix">{key.start}</code>…
                    </td>
                    <td className="px-3 py-2">{PERMISSIONS[key.permission]}</td>
                    <td className="px-3 py-2">{formatDate(key.createdAt)}</td>
                    <td className="px-3 py-2">{formatDate(key.expiresAt)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Revoke ${key.name ?? "key"}`}
                        onClick={() => setRevoking(key)}
                      >
                        <Trash2 aria-hidden="true" />
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="mcp-heading" className="flex flex-col gap-3">
        <h2 id="mcp-heading" className="text-lg font-semibold">
          Connect an MCP client
        </h2>
        <p className="text-sm text-muted-foreground">
          Add this to your MCP client config. Replace the placeholder with a key
          from this page.
        </p>
        <pre
          data-testid="mcp-config"
          className="overflow-x-auto rounded-lg border bg-card p-3 text-xs"
        >
          {config}
        </pre>
      </section>

      <Dialog
        open={newKey !== null}
        onOpenChange={(open) => {
          if (!open) setNewKey(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy your API key</DialogTitle>
            <DialogDescription>
              This is the only time the full key shows. Store it now. If you
              lose it, revoke it and create a new one.
            </DialogDescription>
          </DialogHeader>
          <code
            data-testid="new-api-key"
            className="block rounded-lg border bg-muted p-3 text-xs break-all"
          >
            {newKey}
          </code>
          <DialogFooter>
            <Button variant="outline" onClick={copyKey}>
              {copy === "copied" ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {copy === "copied"
                ? "Copied"
                : copy === "failed"
                  ? "Copy failed"
                  : "Copy key"}
            </Button>
            <Button onClick={() => setNewKey(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke this key?</DialogTitle>
            <DialogDescription>
              Clients that use {revoking?.name ?? "this key"} lose access at
              once. You cannot undo this.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoking(null)}>
              Keep key
            </Button>
            <Button variant="destructive" onClick={revoke}>
              Revoke key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
