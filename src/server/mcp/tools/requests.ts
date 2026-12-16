import { z } from "zod";
import { requestView } from "@/server/api/openapi";
import {
  cancelRequest,
  claimRequest,
  createRequest,
  fulfillRequest,
  listRequests,
} from "@/server/services/requests";
import {
  createRequestInput,
  fulfillRequestInput,
  listRequestsQuery,
} from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const requestRef = z.object({ id: z.string().min(1).describe("Request id.") });

export function registerRequestTools(
  define: DefineTool,
  { actor, db }: McpCtx,
): void {
  define(
    "request_new_model",
    "Ask the community for a model that does not exist yet. Give a title and a prompt that describes the model.",
    createRequestInput,
    async (input) => requestView(await createRequest(db, actor, input)),
  );
  define(
    "list_requests",
    "List model requests. Filter by status, or set mine to true to see your own requests.",
    listRequestsQuery.extend({
      mine: z
        .union([z.boolean(), z.enum(["true", "false"])])
        .optional()
        .describe("Set to true to list only your own requests."),
    }),
    async (input) => {
      const page = await listRequests(db, {
        status: input.status,
        mine: input.mine === true || input.mine === "true" ? actor : undefined,
        cursor: input.cursor,
        limit: input.limit,
      });
      return { ...page, items: page.items.map(requestView) };
    },
  );
  define(
    "claim_request",
    "Claim an open request before you work on it. Use it so that no one else builds the same model.",
    requestRef,
    async ({ id }) => requestView(await claimRequest(db, actor, id)),
  );
  define(
    "fulfill_request",
    "Mark a claimed request as done with a model you own. Upload the model first.",
    requestRef.extend(fulfillRequestInput.shape),
    async ({ id, model }) =>
      requestView(await fulfillRequest(db, actor, id, model)),
  );
  define(
    "cancel_request",
    "Cancel a request that you made.",
    requestRef,
    async ({ id }) => requestView(await cancelRequest(db, actor, id)),
  );
}
