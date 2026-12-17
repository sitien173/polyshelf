import { z } from "zod";
import {
  deleteFile,
  deleteMedia,
  getUploadStatus,
} from "@/server/services/files";
import { listMyModels, setThumbnail } from "@/server/services/models";
import { listMyModelsQuery } from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const modelRef = z.object({
  model: z.string().min(1).describe("Model id or slug."),
});

export function registerOwnerTools(
  define: DefineTool,
  { actor, db, storage, enqueue }: McpCtx,
): void {
  define(
    "list_my_models",
    "List the models you own, newest first. Use status to find failed or draft models. Pass nextCursor as cursor to get the next page.",
    listMyModelsQuery,
    (input) => listMyModels(db, actor, input),
  );
  define(
    "get_upload_status",
    "Return the state of one upload of a model you own, with the validation report. Use it after complete_upload.",
    modelRef.extend({ uploadId: z.string().min(1) }),
    ({ model, uploadId }) => getUploadStatus(db, actor, model, uploadId),
  );
  define(
    "delete_file",
    "Delete one file of a model you own. If it is the last ready GLB, the model becomes a draft.",
    modelRef.extend({ fileId: z.string().min(1) }),
    async ({ model, fileId }) => {
      await deleteFile(db, storage, actor, model, fileId, { enqueue });
      return { deleted: true };
    },
  );
  define(
    "delete_media",
    "Delete one image of a model you own. If it is the thumbnail, the model has no thumbnail after this.",
    modelRef.extend({ mediaId: z.string().min(1) }),
    async ({ model, mediaId }) => {
      await deleteMedia(db, storage, actor, model, mediaId);
      return { deleted: true };
    },
  );
  define(
    "set_thumbnail",
    "Set the thumbnail of a model you own to one of its ready images.",
    modelRef.extend({ mediaId: z.string().min(1) }),
    async ({ model, mediaId }) => {
      await setThumbnail(db, actor, model, mediaId);
      return { updated: true };
    },
  );
}
