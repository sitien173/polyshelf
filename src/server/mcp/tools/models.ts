import { z } from "zod";
import { createDownload } from "@/server/services/downloads";
import { getModel, listModels } from "@/server/services/models";
import {
  downloadQuery,
  listModelsQuery,
  searchQuery,
} from "@/server/services/schemas";
import { searchModels } from "@/server/services/search";
import type { DefineTool, McpCtx } from "../server";

const modelRef = z.object({
  model: z.string().min(1).describe("Model id or slug."),
});

export function registerModelTools(
  define: DefineTool,
  { actor, db, storage }: McpCtx,
): void {
  define(
    "search_models",
    "Find models by a natural language query. Use it when you know what the model looks like but not its name. It ignores accents and matches partial words and small typos. Each result has a snippet and highlight ranges as [start, end) indices in the snippet.",
    searchQuery.extend({ tags: z.array(z.string().min(1)).optional() }),
    (input) => searchModels(db, actor, input),
  );
  define(
    "list_models",
    "List models, newest first or by downloads. Use it to browse a category, a tag, or the models of one owner.",
    listModelsQuery,
    (input) => listModels(db, actor, input),
  );
  define(
    "get_model",
    "Return all fields of one model by id or slug. Use it before a download or an edit.",
    modelRef,
    ({ model }) => getModel(db, actor, model),
  );
  define(
    "download_model",
    "Return a presigned download URL, the size, and the sha256 of one model file. The URL expires in 5 minutes and the tool returns no file content.",
    modelRef.extend({ format: downloadQuery.shape.format }),
    ({ model, format }) => createDownload(db, storage, actor, model, format),
  );
}
