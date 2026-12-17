import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { Db } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { metrics } from "@/server/observability/metrics";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import type { Actor } from "@/server/services/types";
import type { Storage } from "@/server/storage/s3";
import { registerCategoryTools } from "./tools/categories";
import { registerCollectionTools } from "./tools/collections";
import { registerKitTools } from "./tools/kits";
import { registerModelTools } from "./tools/models";
import { registerOwnerTools } from "./tools/owner";
import { registerRequestTools } from "./tools/requests";
import { registerUploadTools } from "./tools/uploads";

export type McpCtx = {
  actor: Actor;
  db: Db;
  storage: Storage;
  enqueue: Enqueue;
};

/** Registers one tool. A thrown error becomes an `isError` result with `code` and `message`. */
export type DefineTool = <S extends z.ZodObject>(
  name: string,
  description: string,
  schema: S,
  run: (input: z.infer<S>) => Promise<unknown>,
) => void;

function textResult(value: unknown, isError = false) {
  const text = JSON.stringify(value ?? null);
  return { content: [{ type: "text" as const, text }], isError };
}

function errorResult(err: unknown) {
  if (err instanceof AppError) {
    return textResult({ code: err.code, message: err.message }, true);
  }
  // The summary has no stack, params, or unknown message. Unknown errors leak no detail to the agent.
  logger.error({ err: errorSummary(err) }, "mcp error");
  return textResult(
    { code: "internal", message: "Internal server error." },
    true,
  );
}

/** Builds a server for one request. The actor is fixed for the life of the server. */
export function createMcpServer(ctx: McpCtx): McpServer {
  const server = new McpServer({ name: "polyshelf", version: "1.0.0" });
  const define: DefineTool = (name, description, schema, run) => {
    server.registerTool(
      name,
      { description, inputSchema: schema as z.ZodObject },
      async (input) => {
        try {
          const result = textResult(await run(input as z.infer<typeof schema>));
          metrics.mcpToolCalls.inc({ tool: name, outcome: "ok" });
          return result;
        } catch (err) {
          metrics.mcpToolCalls.inc({ tool: name, outcome: "error" });
          return errorResult(err);
        }
      },
    );
  };
  registerModelTools(define, ctx);
  registerRequestTools(define, ctx);
  registerUploadTools(define, ctx);
  registerOwnerTools(define, ctx);
  registerCategoryTools(define, ctx);
  registerKitTools(define, ctx);
  registerCollectionTools(define, ctx);
  return server;
}
