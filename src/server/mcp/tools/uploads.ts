import { z } from "zod";
import { completeUpload, createUpload } from "@/server/services/files";
import {
  createModel,
  deleteModel,
  updateModel,
} from "@/server/services/models";
import {
  createModelInput,
  createUploadInput,
  updateModelInput,
} from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const modelRef = z.object({
  model: z.string().min(1).describe("Model id or slug."),
});

export function registerUploadTools(
  define: DefineTool,
  { actor, db, storage, enqueue }: McpCtx,
): void {
  define(
    "upload_model",
    "Create a model and get one presigned PUT URL for each file. Send each file to its URL with HTTP PUT, then call complete_upload for each upload.",
    createModelInput.extend({
      files: z.array(createUploadInput).min(1).max(10),
    }),
    async ({ files, ...fields }) => {
      const created = await createModel(db, actor, fields);
      try {
        const uploads = [];
        for (const file of files) {
          uploads.push(
            await createUpload(db, storage, actor, created.id, file),
          );
        }
        return { model: created, uploads };
      } catch (err) {
        // Do not leave a model without files behind.
        await deleteModel(db, actor, created.id, { enqueue }).catch(
          () => undefined,
        );
        throw err;
      }
    },
  );
  define(
    "complete_upload",
    "Tell the server that a file is uploaded. Use it after the PUT succeeds. The server then validates the file.",
    modelRef.extend({ uploadId: z.string().min(1) }),
    ({ model, uploadId }) =>
      completeUpload(db, storage, actor, model, uploadId, { enqueue }),
  );
  define(
    "update_model",
    "Edit fields of a model you own. Send only the fields to change inside changes.",
    modelRef.extend({ changes: updateModelInput }),
    ({ model, changes }) => updateModel(db, actor, model, changes, { enqueue }),
  );
  define(
    "delete_model",
    "Delete a model you own.",
    modelRef,
    async ({ model }) => {
      await deleteModel(db, actor, model, { enqueue });
      return { deleted: true };
    },
  );
}
