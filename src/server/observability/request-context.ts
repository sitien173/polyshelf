import { AsyncLocalStorage } from "node:async_hooks";

// Next.js can load this module in more than one bundle. One shared store keeps the id visible to all.
const key = Symbol.for("polyshelf.requestContext");
const g = globalThis as { [key]?: AsyncLocalStorage<string> };
g[key] ??= new AsyncLocalStorage<string>();
const store = g[key];

const VALID_ID = /^[A-Za-z0-9._-]{1,128}$/;

export function runWithRequestId<T>(id: string, fn: () => T): T {
  return store.run(id, fn);
}

export function getRequestId(): string | undefined {
  return store.getStore();
}

/** Reuses an incoming id only when it is short and plain, so a client cannot inject log content. */
export function newRequestId(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming && VALID_ID.test(incoming) ? incoming : crypto.randomUUID();
}
