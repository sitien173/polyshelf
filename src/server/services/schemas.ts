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
  q: z.string().trim().min(1).max(200),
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

export const createRequestInput = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().max(4000),
  category: z.string().trim().min(1).max(80).optional(),
});

export const fulfillRequestInput = z.object({
  model: z.string().min(1),
});
