import { apiRoute } from "@/server/api/handler";
import { getDb } from "@/server/db/client";
import { ensureCategory, listCategories } from "@/server/services/categories";
import { createCategoryInput } from "@/server/services/schemas";

export const GET = apiRoute<Record<string, never>>(
  { auth: "public", route: "/api/v1/categories" },
  async () => ({ items: await listCategories(getDb()) }),
);

/** Returns the existing category when the slug exists, so the status is 200. */
export const POST = apiRoute<Record<string, never>>(
  { auth: "write", route: "/api/v1/categories" },
  async ({ req, actor }) => {
    const { name } = createCategoryInput.parse(await req.json());
    return ensureCategory(getDb(), actor as NonNullable<typeof actor>, name);
  },
);
