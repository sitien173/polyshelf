import type { Metadata } from "next";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "API and MCP docs" };
export const dynamic = "force-dynamic";

const TOOLS: readonly (readonly [string, string])[] = [
  ["search_models", "Find models with a natural language query."],
  [
    "list_models",
    "List models by newest, by downloads, by category, by tag, or by owner.",
  ],
  ["get_model", "Return all fields of one model by id or slug."],
  [
    "download_model",
    "Return a presigned download URL, the size, and the sha256 of one file.",
  ],
  [
    "request_new_model",
    "Ask the community for a model that does not exist yet.",
  ],
  ["list_requests", "List model requests, optionally only your own."],
  ["claim_request", "Claim an open request before you work on it."],
  ["fulfill_request", "Mark a claimed request as done with a model you own."],
  ["cancel_request", "Cancel a request that you made."],
  ["upload_model", "Create a model and get presigned PUT URLs for its files."],
  [
    "complete_upload",
    "Tell the server that a file is uploaded so that it validates the file.",
  ],
  ["update_model", "Edit fields of a model you own."],
  ["delete_model", "Delete a model you own."],
  ["list_categories", "List all categories with their model counts."],
  [
    "create_category",
    "Create a category, or return the one with the same name.",
  ],
];

const PRE_CLASS =
  "overflow-x-auto rounded-lg border bg-muted/50 p-3 text-xs leading-relaxed";

export default function DocsPage() {
  const origin = new URL(getEnv().BETTER_AUTH_URL).origin;
  const mcpUrl = `${origin}/api/mcp`;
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

  return (
    <div className="flex max-w-3xl flex-col gap-8 pb-12">
      <h1 className="text-3xl font-semibold tracking-tight">
        API and MCP docs
      </h1>

      <section className="flex flex-col gap-3" aria-labelledby="rest">
        <h2 id="rest" className="text-xl font-semibold">
          REST API
        </h2>
        <p className="text-sm text-muted-foreground">
          The REST API lives under <code>{origin}/api/v1</code>. It returns
          JSON. Errors have the shape{" "}
          <code>{'{"error":{"code","message"}}'}</code>. Read the full contract
          in the{" "}
          <a href="/api/v1/openapi.json" className="underline">
            OpenAPI document
          </a>
          .
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="auth">
        <h2 id="auth" className="text-xl font-semibold">
          Authentication
        </h2>
        <p className="text-sm text-muted-foreground">
          Create an API key on your{" "}
          <a href="/dashboard" className="underline">
            dashboard
          </a>
          . The site shows the key once. Send it in the Authorization header.
          The API reads keys only from this header and ignores session cookies.
        </p>
        <pre className={PRE_CLASS}>
          <code>{`curl -H "Authorization: Bearer <YOUR_API_KEY>" ${origin}/api/v1/models`}</code>
        </pre>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="mcp">
        <h2 id="mcp" className="text-xl font-semibold">
          MCP server
        </h2>
        <p className="text-sm text-muted-foreground">
          The MCP endpoint uses Streamable HTTP and needs an API key.
        </p>
        <p className="text-sm">
          Endpoint: <code data-testid="mcp-url">{mcpUrl}</code>
        </p>
        <h3 className="text-base font-medium">Client configuration</h3>
        <pre className={PRE_CLASS}>
          <code>{config}</code>
        </pre>
        <h3 className="text-base font-medium">Tools</h3>
        <ul className="flex flex-col gap-1.5 text-sm">
          {TOOLS.map(([name, summary]) => (
            <li key={name}>
              <code className="font-medium">{name}</code>
              <span className="text-muted-foreground"> {summary}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
