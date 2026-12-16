type RouteHandler<P> = (
  req: Request,
  ctx: { params: Promise<P> },
) => Promise<Response>;

// A parsed JSON body has no fixed shape.
// biome-ignore lint/suspicious/noExplicitAny: test helper
export type Json = any;

export type CallOptions = {
  method?: string;
  /** Bearer key. Sent in the Authorization header. */
  key?: string;
  body?: unknown;
  headers?: Record<string, string>;
};

/** Calls a route handler directly with a `Request`, the way Next.js does. */
export async function call<P = Record<string, never>>(
  handler: RouteHandler<P>,
  path: string,
  params: P,
  opts: CallOptions = {},
): Promise<{ status: number; body: Json; headers: Headers }> {
  const headers = new Headers(opts.headers);
  if (opts.key) headers.set("authorization", `Bearer ${opts.key}`);
  let body: string | undefined;
  if (opts.body !== undefined) {
    body =
      typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    headers.set("content-type", "application/json");
  }
  const request = new Request(`http://localhost${path}`, {
    method: opts.method ?? "GET",
    headers,
    body,
  });
  const response = await handler(request, { params: Promise.resolve(params) });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
  };
}
