import { z } from "zod";
import { requestView } from "@/server/api/openapi";
import {
  completeRequestUpload,
  createRequestWithImages,
  updateRequest,
} from "@/server/services/files";
import {
  cancelRequest,
  claimRequest,
  fulfillRequest,
  listRequests,
} from "@/server/services/requests";
import {
  createRequestInput,
  fulfillRequestInput,
  listRequestsQuery,
  updateRequestInput,
} from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const requestRef = z.object({ id: z.string().min(1).describe("Request id.") });

export function registerRequestTools(
  define: DefineTool,
  { actor, db, storage, enqueue }: McpCtx,
): void {
  const view = (row: Parameters<typeof requestView>[0]) =>
    requestView(row, actor, storage, db);
  define(
    "request_new_model",
    "Ask the community for a model that does not exist yet. Give a title and a prompt that describes the model. Add a private note, and up to 5 reference images. Send each image to its returned URL with HTTP PUT, then call complete_request_upload.",
    createRequestInput,
    async (input) => {
      const { request, uploads } = await createRequestWithImages(
        db,
        storage,
        actor,
        input,
      );
      return { ...(await view(request)), uploads };
    },
  );
  define(
    "update_request",
    "Edit the title, prompt, note, or images of your own open request. New images return upload URLs.",
    requestRef.extend(updateRequestInput.shape),
    async ({ id, ...changes }) => {
      const { request, uploads } = await updateRequest(
        db,
        storage,
        actor,
        id,
        changes,
      );
      return { ...(await view(request)), uploads };
    },
  );
  define(
    "complete_request_upload",
    "Tell the server that a request image is uploaded. Use it after the PUT succeeds. The server then validates the image.",
    requestRef.extend({ uploadId: z.string().min(1) }),
    ({ id, uploadId }) =>
      completeRequestUpload(db, actor, id, uploadId, enqueue),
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
      return { ...page, items: await Promise.all(page.items.map(view)) };
    },
  );
  define(
    "claim_request",
    "Claim an open request before you work on it. Use it so that no one else builds the same model.",
    requestRef,
    async ({ id }) => view(await claimRequest(db, actor, id)),
  );
  define(
    "fulfill_request",
    "Mark a claimed request as done with a model you own. Upload the model first.",
    requestRef.extend(fulfillRequestInput.shape),
    async ({ id, model }) => view(await fulfillRequest(db, actor, id, model)),
  );
  define(
    "cancel_request",
    "Cancel a request that you made.",
    requestRef,
    async ({ id }) => view(await cancelRequest(db, actor, id)),
  );
}
