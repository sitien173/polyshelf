import { z } from "zod";

const license = z.enum([
  "cc0",
  "cc-by-4.0",
  "cc-by-nc-4.0",
  "all-rights-reserved",
]);
const visibility = z.enum(["public", "unlisted"]);
const fileKindEnum = z.enum(["glb", "fbx", "obj", "stl", "usdz", "zip"]);

const modelFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  prompt: z.string().max(4000),
  notes: z.string().max(4000),
  tags: z.array(z.string()),
  category: z.string().trim().min(1).max(80),
  license,
  visibility,
};

export const createModelInput = z.object({
  title: modelFields.title,
  description: modelFields.description.optional(),
  prompt: modelFields.prompt.optional(),
  notes: modelFields.notes.optional(),
  tags: modelFields.tags.optional(),
  category: modelFields.category.optional(),
  license: license.optional(),
  visibility: visibility.optional(),
});
export type CreateModelInput = z.infer<typeof createModelInput>;

export const updateModelInput = createModelInput
  .partial()
  .extend({ category: modelFields.category.nullable().optional() })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "Provide at least one field to update",
  });
export type UpdateModelInput = z.infer<typeof updateModelInput>;

export const listModelsQuery = z.object({
  category: z.string().min(1).optional(),
  tag: z.string().min(1).optional(),
  owner: z.string().min(1).optional(),
  sort: z.enum(["newest", "downloads"]).default("newest"),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});
export type ListModelsQuery = z.infer<typeof listModelsQuery>;

const kitFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  visibility,
  models: z.array(z.string().min(1)).max(100),
};

export const createKitInput = z.object({
  title: kitFields.title,
  description: kitFields.description.optional(),
  visibility: kitFields.visibility.optional(),
  models: kitFields.models.optional(),
});
export type CreateKitInput = z.infer<typeof createKitInput>;

export const updateKitFields = z.object({
  title: kitFields.title.optional(),
  description: kitFields.description.optional(),
  visibility: kitFields.visibility.optional(),
  coverModel: z.string().min(1).nullable().optional(),
});

export const updateKitInput = updateKitFields.refine(
  (value) => Object.values(value).some((v) => v !== undefined),
  {
    message: "Provide at least one field to update",
  },
);
export type UpdateKitInput = z.infer<typeof updateKitInput>;

export const kitModelsInput = z.object({
  models: kitFields.models.min(1),
});

/** An empty list is the member set of an empty kit, so reorder allows it. */
export const reorderKitModelsInput = z.object({ models: kitFields.models });

export const listKitsQuery = z.object({
  owner: z.string().min(1).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

const collectionFields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  visibility: z.enum(["public", "unlisted", "private"]),
  models: z.array(z.string().min(1)).max(100),
};

/** A new collection is private unless the caller says otherwise. */
export const createCollectionInput = z.object({
  name: collectionFields.name,
  description: collectionFields.description.optional(),
  visibility: collectionFields.visibility.optional(),
  models: collectionFields.models.optional(),
});
export type CreateCollectionInput = z.infer<typeof createCollectionInput>;

export const updateCollectionFields = z.object({
  name: collectionFields.name.optional(),
  description: collectionFields.description.optional(),
  visibility: collectionFields.visibility.optional(),
});

export const updateCollectionInput = updateCollectionFields.refine(
  (value) => Object.values(value).some((v) => v !== undefined),
  { message: "Provide at least one field to update" },
);
export type UpdateCollectionInput = z.infer<typeof updateCollectionInput>;

export const collectionModelsInput = z.object({
  models: collectionFields.models.min(1),
});

export const listCollectionsQuery = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

export const createUploadInput = z.object({
  kind: z.enum([...fileKindEnum.options, "image"]),
  filename: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  contentType: z.string().min(1).max(255),
  role: z.enum(["reference", "gallery", "thumbnail"]).optional(),
});
export type CreateUploadInput = z.infer<typeof createUploadInput>;

export const downloadQuery = z.object({ format: fileKindEnum });
export type DownloadQuery = z.infer<typeof downloadQuery>;

/** Input schemas of the REST routes and the MCP tools that no service defines. */

export const searchQuery = z.object({
  // An empty q is valid. The service returns an empty page.
  q: z.string().trim().max(200),
  category: z.string().min(1).optional(),
  tags: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    )
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
});

/** Kits and public collections have no category or tag filter. */
export const searchPageQuery = searchQuery.pick({
  q: true,
  limit: true,
  cursor: true,
});

export const relatedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(24).default(12),
});

export const reportInput = z.object({
  reason: z.enum(["copyright", "illegal", "offensive", "spam", "other"]),
  details: z.string().max(2000).optional(),
});

export const createCategoryInput = z.object({
  name: z.string().trim().min(1).max(80),
});

export const listTagsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const requestStatus = z.enum([
  "open",
  "claimed",
  "fulfilled",
  "cancelled",
]);

export const listRequestsQuery = z.object({
  status: requestStatus.optional(),
  mine: z.enum(["true", "false"]).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

export const requestImageInput = z.object({
  filename: z.string().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  contentType: z.string().min(1).max(100),
});

export const createRequestInput = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().max(4000),
  category: z.string().trim().min(1).max(80).optional(),
  note: z.string().max(4000).optional(),
  images: z.array(requestImageInput).max(5).optional(),
});

export const updateRequestInput = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().max(4000).optional(),
  note: z.string().max(4000).optional(),
  images: z.array(requestImageInput).max(5).optional(),
});

export type RequestImageInput = z.infer<typeof requestImageInput>;
export type CreateRequestInput = z.infer<typeof createRequestInput>;
export type UpdateRequestInput = z.infer<typeof updateRequestInput>;

export const fulfillRequestInput = z.object({
  model: z.string().min(1),
});

export const modelStatusFilter = z.enum([
  "draft",
  "processing",
  "ready",
  "failed",
  "hidden",
]);

export const listMyModelsQuery = z.object({
  status: modelStatusFilter.optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

export const setThumbnailInput = z.object({ mediaId: z.string().min(1) });
