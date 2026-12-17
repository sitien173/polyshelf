import { and, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { model } from "../db/schema";
import type { Actor } from "./types";

/**
 * The one rule for the models that a viewer sees without owning them. A model
 * must be ready, public, and not deleted. An admin also sees hidden models.
 * `link` drops the public check, because anyone with the link sees an unlisted
 * model. Callers that let owners see more add `managedModelCondition`.
 */
export function visibleModelCondition(
  viewer: Actor | null,
  opts: { link?: boolean } = {},
): SQL {
  const statuses: (typeof model.$inferSelect)["status"][] =
    viewer?.role === "admin" ? ["ready", "hidden"] : ["ready"];
  return and(
    isNull(model.deletedAt),
    inArray(model.status, statuses),
    opts.link ? undefined : eq(model.visibility, "public"),
  ) as SQL;
}

/** The models that the viewer owns, or every model for an admin. */
export function managedModelCondition(viewer: Actor | null): SQL {
  if (!viewer) return sql`false`;
  return viewer.role === "admin" ? sql`true` : eq(model.ownerId, viewer.userId);
}
