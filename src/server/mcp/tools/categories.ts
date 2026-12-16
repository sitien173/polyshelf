import { z } from "zod";
import { ensureCategory, listCategories } from "@/server/services/categories";
import { createCategoryInput } from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

export function registerCategoryTools(
  define: DefineTool,
  { actor, db }: McpCtx,
): void {
  define(
    "list_categories",
    "List all categories with their model counts. Use it to pick a category before an upload.",
    z.object({}),
    async () => ({ items: await listCategories(db) }),
  );
  define(
    "create_category",
    "Create a category, or return the existing one with the same name.",
    createCategoryInput,
    ({ name }) => ensureCategory(db, actor, name),
  );
}
