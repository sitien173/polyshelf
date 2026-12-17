import { z } from "zod";
import { AppError } from "@/server/services/errors";
import {
  addKitModels,
  createKit,
  deleteKit,
  getKit,
  getKitDownload,
  listKits,
  removeKitModels,
  reorderKitModels,
  searchKits,
  updateKit,
} from "@/server/services/kits";
import {
  createKitInput,
  kitModelsInput,
  listKitsQuery,
  reorderKitModelsInput,
  searchPageQuery,
  updateKitFields,
  updateKitInput,
} from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const kitRef = z.object({
  kit: z.string().min(1).describe("Kit id or slug."),
});

export function registerKitTools(
  define: DefineTool,
  { actor, db, storage, enqueue }: McpCtx,
): void {
  const deps = { enqueue };
  define(
    "create_kit",
    "Create a kit, a named and ordered set of your own models. Pass model ids or slugs in models to fill it at once. Use it to bundle models for one download.",
    createKitInput,
    (input) => createKit(db, actor, input, deps),
  );
  define(
    "update_kit",
    "Change the title, description, visibility, or cover model of a kit you own. The cover must be a member. Pass null as coverModel to clear it.",
    updateKitFields.extend(kitRef.shape),
    ({ kit, ...fields }) => {
      // The tool schema has no refinement, because the SDK would reject the call as plain text.
      const parsed = updateKitInput.safeParse(fields);
      if (!parsed.success) {
        throw new AppError("invalid_input", parsed.error.issues[0].message);
      }
      return updateKit(db, actor, kit, parsed.data, deps);
    },
  );
  define(
    "delete_kit",
    "Delete a kit you own. The models stay. Use it when you no longer need the bundle.",
    kitRef,
    async ({ kit }) => {
      await deleteKit(db, actor, kit);
      return { deleted: true };
    },
  );
  define(
    "get_kit",
    "Return one kit by id or slug, with its members in order. Use it before a download or an edit.",
    kitRef,
    ({ kit }) => getKit(db, storage, actor, kit),
  );
  define(
    "list_kits",
    "List kits, newest first. Pass owner as me for your own kits, including unlisted ones. Pass nextCursor as cursor to get the next page.",
    listKitsQuery,
    (input) => listKits(db, actor, input),
  );
  define(
    "search_kits",
    "Find public kits by title, member model title, or description. Each result has a snippet and highlight ranges. Pass nextCursor as cursor to get the next page.",
    searchPageQuery,
    (input) => searchKits(db, storage, actor, input),
  );
  define(
    "add_kit_models",
    "Add models to the end of a kit you own. A model that is a member already is skipped. Only your own models are allowed.",
    kitRef.extend(kitModelsInput.shape),
    ({ kit, models }) => addKitModels(db, actor, kit, models, deps),
  );
  define(
    "remove_kit_models",
    "Remove models from a kit you own. The models themselves stay.",
    kitRef.extend(kitModelsInput.shape),
    ({ kit, models }) => removeKitModels(db, actor, kit, models, deps),
  );
  define(
    "reorder_kit_models",
    "Set the full order of a kit you own. The list must name each non-deleted member exactly once and no other model, else nothing changes.",
    kitRef.extend(reorderKitModelsInput.shape),
    ({ kit, models }) => reorderKitModels(db, actor, kit, models, deps),
  );
  define(
    "download_kit",
    "Return a presigned URL, the size, and the sha256 of the kit ZIP. The URL expires in 5 minutes. If the status is building, wait 30 seconds and call again. If it is failed, read the reason, change the kit, and call again.",
    kitRef,
    ({ kit }) => getKitDownload(db, storage, actor, kit, "mcp", deps),
  );
}
