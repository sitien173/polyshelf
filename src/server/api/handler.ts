import { ZodError } from "zod";
import { actorFromHeaders, requireActor } from "@/server/auth/actor";
import { errorSummary, logger } from "@/server/observability/logger";
import { metrics } from "@/server/observability/metrics";
import {
  newRequestId,
  runWithRequestId,
} from "@/server/observability/request-context";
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
  // The summary has no stack, params, or unknown message. A note must not reach the log.
  logger.error({ err: errorSummary(err) }, "api error");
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

/** Returns the response with the request id header. A copy keeps the stream and works when the headers are immutable. */
function withRequestId(res: Response, id: string): Response {
  const headers = new Headers(res.headers);
  headers.set("x-request-id", id);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * Wraps a route function. It resolves the actor from the Bearer key (or from
 * the session on public rest routes), enforces the auth level, and maps errors.
 * The function may return a `Response`. Any other value becomes a 200 JSON body.
 */
export function apiRoute<P>(
  opts: {
    auth: "public" | "read" | "write";
    channel?: "rest" | "mcp";
    /** The route template, such as `/api/v1/models/:id`. It is the metrics label, so it never comes from the URL. */
    route: string;
  },
  fn: (ctx: {
    req: Request;
    actor: Actor | null;
    params: P;
  }) => Promise<unknown>,
): (req: Request, ctx: { params: Promise<P> }) => Promise<Response> {
  const channel = opts.channel ?? "rest";
  return (req, ctx) => {
    const requestId = newRequestId(req.headers);
    return runWithRequestId(requestId, async () => {
      const started = performance.now();
      const route = opts.route;
      let response: Response;
      try {
        const params = await ctx?.params;
        const found = await actorFromHeaders(req.headers, channel, {
          allowSession: channel === "rest" && opts.auth === "public",
        });
        const actor =
          opts.auth === "public"
            ? found
            : requireActor(
                found,
                opts.auth === "write" ? "read+write" : "read",
              );
        const result = await fn({
          req: mapJsonErrors(req),
          actor,
          params: params as P,
        });
        response = result instanceof Response ? result : Response.json(result);
      } catch (err) {
        response = errorResponse(err);
      }
      const seconds = (performance.now() - started) / 1000;
      metrics.httpDuration.observe(
        { method: req.method, route, status: String(response.status) },
        seconds,
      );
      logger.info(
        {
          method: req.method,
          route,
          status: response.status,
          durationMs: Math.round(seconds * 1000),
        },
        "request",
      );
      return withRequestId(response, requestId);
    });
  };
}
