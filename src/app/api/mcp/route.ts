import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { createMcpServer } from "@/server/mcp/server";
import { enqueue } from "@/server/queue/boss";
import { getStorage } from "@/server/storage/s3";

/**
 * Stateless Streamable HTTP. Each request gets its own server and transport.
 * The route accepts a Bearer API key only and never a session cookie.
 */
const handle = apiRoute<Record<string, never>>(
  { auth: "read", channel: "mcp", route: "/api/mcp" },
  async ({ req, actor }) => {
    const server = createMcpServer({
      actor: actor as NonNullable<typeof actor>,
      db: getDb(),
      storage: getStorage(),
      enqueue,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
);

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
