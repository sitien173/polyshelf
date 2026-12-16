import { ZodError } from "zod";
import { actorFromHeaders, requireActor } from "@/server/auth/actor";
import { AppError, httpStatus } from "@/server/services/errors";
import type { Actor } from "@/server/services/types";

function body(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Maps any thrown value to the one error shape. Unknown errors leak no detail. */
export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return body(err.code, err.message, httpStatus(err.code));
  }
  if (err instanceof ZodError) {
    const message = err.issues
      .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
      .join("; ");
    return body("invalid_input", message, httpStatus("invalid_input"));
  }
  // Log the message only. A stack trace or an auth header must not reach the log.
  console.error("api error:", err instanceof Error ? err.message : "unknown");
  return body("internal", "Internal server error.", httpStatus("internal"));
}

/** Makes `req.json()` throw an `invalid_input` error on a parse failure. No other SyntaxError maps to it. */
function mapJsonErrors(req: Request): Request {
  const parse = req.json.bind(req);
  req.json = async () => {
    try {
      return await parse();
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new AppError("invalid_input", "Malformed JSON body.");
      }
      throw err;
    }
  };
  return req;
}

/**
 * Wraps a route function. It resolves the actor from the Bearer key (or from
 * the session on public rest routes), enforces the auth level, and maps errors.
 * The function may return a `Response`. Any other value becomes a 200 JSON body.
 */
export function apiRoute<P>(
  opts: { auth: "public" | "read" | "write"; channel?: "rest" | "mcp" },
  fn: (ctx: {
    req: Request;
    actor: Actor | null;
    params: P;
  }) => Promise<unknown>,
): (req: Request, ctx: { params: Promise<P> }) => Promise<Response> {
  const channel = opts.channel ?? "rest";
  return async (req, ctx) => {
    try {
      const params = await ctx?.params;
      const found = await actorFromHeaders(req.headers, channel, {
        allowSession: channel === "rest" && opts.auth === "public",
      });
      const actor =
        opts.auth === "public"
          ? found
          : requireActor(found, opts.auth === "write" ? "read+write" : "read");
      const result = await fn({
        req: mapJsonErrors(req),
        actor,
        params: params as P,
      });
      return result instanceof Response ? result : Response.json(result);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
