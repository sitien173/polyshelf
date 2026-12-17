import { z } from "zod";
import {
  addCollectionModels,
  createCollection,
  deleteCollection,
  getCollection,
  listMyCollections,
  removeCollectionModels,
  searchCollections,
  updateCollection,
} from "@/server/services/collections";
import { AppError } from "@/server/services/errors";
import {
  collectionModelsInput,
  createCollectionInput,
  listCollectionsQuery,
  searchPageQuery,
  updateCollectionFields,
  updateCollectionInput,
} from "@/server/services/schemas";
import type { DefineTool, McpCtx } from "../server";

const collectionRef = z.object({
  collection: z.string().min(1).describe("Collection id."),
});

export function registerCollectionTools(
  define: DefineTool,
  { actor, db, storage }: McpCtx,
): void {
  define(
    "create_collection",
    "Create a collection, a named list of models that you can see, from any owner. The visibility is private unless you pass public or unlisted. Pass model ids or slugs in models to fill it at once.",
    createCollectionInput,
    (input) => createCollection(db, actor, input),
  );
  define(
    "update_collection",
    "Change the name, description, or visibility of a collection you own.",
    updateCollectionFields.extend(collectionRef.shape),
    ({ collection, ...fields }) => {
      // The tool schema has no refinement, because the SDK would reject the call as plain text.
      const parsed = updateCollectionInput.safeParse(fields);
      if (!parsed.success) {
        throw new AppError("invalid_input", parsed.error.issues[0].message);
      }
      return updateCollection(db, actor, collection, parsed.data);
    },
  );
  define(
    "delete_collection",
    "Delete a collection you own for good. The models stay.",
    collectionRef,
    async ({ collection }) => {
      await deleteCollection(db, actor, collection);
      return { deleted: true };
    },
  );
  define(
    "get_collection",
    "Return one collection by id, with its members, newest first. A private collection is visible only to its owner. Pass nextCursor as cursor to get the next page.",
    collectionRef.extend(listCollectionsQuery.shape),
    ({ collection, ...query }) =>
      getCollection(db, storage, actor, collection, query),
  );
  define(
    "list_my_collections",
    "List your own collections, newest first, including private and unlisted ones. Pass nextCursor as cursor to get the next page.",
    listCollectionsQuery,
    (input) => listMyCollections(db, actor, input),
  );
  define(
    "search_collections",
    "Find public collections by name or description. Private and unlisted collections never appear, not even your own. Each result has a snippet and highlight ranges. Pass nextCursor as cursor to get the next page.",
    searchPageQuery,
    (input) => searchCollections(db, storage, actor, input),
  );
  define(
    "add_collection_models",
    "Add models to a collection you own. You can add each model that you can see. A model that is a member already is skipped.",
    collectionRef.extend(collectionModelsInput.shape),
    ({ collection, models }) =>
      addCollectionModels(db, actor, collection, models),
  );
  define(
    "remove_collection_models",
    "Remove models from a collection you own. The models themselves stay.",
    collectionRef.extend(collectionModelsInput.shape),
    ({ collection, models }) =>
      removeCollectionModels(db, actor, collection, models),
  );
}
