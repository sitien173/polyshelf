import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const modelLicense = pgEnum("model_license", [
  "cc0",
  "cc-by-4.0",
  "cc-by-nc-4.0",
  "all-rights-reserved",
]);
export const modelVisibility = pgEnum("model_visibility", [
  "public",
  "unlisted",
]);
export const modelStatus = pgEnum("model_status", [
  "draft",
  "processing",
  "ready",
  "failed",
  "hidden",
]);
export const fileKind = pgEnum("file_kind", [
  "glb",
  "fbx",
  "obj",
  "stl",
  "usdz",
  "zip",
]);
export const uploadStatus = pgEnum("upload_status", [
  "pending",
  "ready",
  "rejected",
]);
export const mediaRole = pgEnum("media_role", [
  "reference",
  "gallery",
  "thumbnail",
]);
export const requestStatus = pgEnum("request_status", [
  "open",
  "claimed",
  "fulfilled",
  "cancelled",
]);
export const reportStatus = pgEnum("report_status", [
  "open",
  "resolved",
  "dismissed",
]);
export const downloadChannel = pgEnum("download_channel", [
  "web",
  "rest",
  "mcp",
]);

export const collectionVisibility = pgEnum("collection_visibility", [
  "public",
  "unlisted",
  "private",
]);

export const kitZipStatus = pgEnum("kit_zip_status", [
  "building",
  "ready",
  "failed",
]);

export const category = pgTable("category", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  mergedIntoId: uuid("merged_into_id").references(
    (): AnyPgColumn => category.id,
    { onDelete: "set null" },
  ),
  createdAt: createdAt(),
});

export const tag = pgTable("tag", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
});

export type ModelStats = {
  vertexCount?: number;
  triangleCount?: number;
  materials?: number;
  textures?: number;
  boundingBox?: { min: number[]; max: number[] };
  fileSize?: number;
};

export const model = pgTable(
  "model",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    prompt: text("prompt").notNull().default(""),
    notes: text("notes").notNull().default(""),
    license: modelLicense("license").notNull().default("cc-by-4.0"),
    visibility: modelVisibility("visibility").notNull().default("public"),
    status: modelStatus("status").notNull().default("draft"),
    thumbnailMediaId: uuid("thumbnail_media_id"),
    tagsText: text("tags_text").notNull().default(""),
    searchTsv: tsvector("search_tsv").generatedAlwaysAs(
      sql`setweight(to_tsvector('polyshelf_simple', coalesce(title, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(tags_text, '')), 'B') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C') || setweight(to_tsvector('polyshelf_simple', coalesce(prompt, '')), 'D')`,
    ),
    stats: jsonb("stats").$type<ModelStats>().notNull().default({}),
    downloadCount: integer("download_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("model_search_tsv_idx").using("gin", t.searchTsv),
    // The wrapper is IMMUTABLE, so an index can use it. The query must use the same expression.
    index("model_title_trgm_idx").using(
      "gin",
      sql`polyshelf_unaccent(${t.title}) gin_trgm_ops`,
    ),
    index("model_tags_trgm_idx").using(
      "gin",
      sql`polyshelf_unaccent(${t.tagsText}) gin_trgm_ops`,
    ),
    index("model_description_trgm_idx").using(
      "gin",
      sql`polyshelf_unaccent(${t.description}) gin_trgm_ops`,
    ),
    index("model_owner_idx").on(t.ownerId),
    index("model_category_idx").on(t.categoryId),
    index("model_status_visibility_idx").on(t.status, t.visibility),
    index("model_created_at_idx").on(t.createdAt),
    // The composite foreign key of kit_model needs this key.
    unique("model_id_owner_uq").on(t.id, t.ownerId),
  ],
);

export const kit = pgTable(
  "kit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    // Titles of the members that every visitor sees, in position order.
    memberText: text("member_text").notNull().default(""),
    searchTsv: tsvector("search_tsv").generatedAlwaysAs(
      sql`setweight(to_tsvector('polyshelf_simple', coalesce(title, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(member_text, '')), 'B') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C')`,
    ),
    coverModelId: uuid("cover_model_id").references(() => model.id, {
      onDelete: "set null",
    }),
    visibility: modelVisibility("visibility").notNull().default("public"),
    // `zipHash` is the build hash that `zipStatus` describes. A failure keeps the hash that failed.
    zipStatus: kitZipStatus("zip_status").notNull().default("building"),
    zipKey: text("zip_key"),
    zipHash: text("zip_hash"),
    zipSizeBytes: bigint("zip_size_bytes", { mode: "number" }),
    zipSha256: text("zip_sha256"),
    zipError: text("zip_error"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("kit_visibility_created_idx")
      .on(t.visibility, t.createdAt)
      .where(sql`${t.deletedAt} is null`),
    index("kit_owner_idx").on(t.ownerId),
    index("kit_search_tsv_idx").using("gin", t.searchTsv),
    // The composite foreign key of kit_model needs this key.
    unique("kit_id_owner_uq").on(t.id, t.ownerId),
  ],
);

export const kitModel = pgTable(
  "kit_model",
  {
    kitId: uuid("kit_id").notNull(),
    modelId: uuid("model_id").notNull(),
    ownerId: text("owner_id").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kitId, t.modelId] }),
    // Postgres keeps the model and the kit with one owner.
    foreignKey({
      columns: [t.kitId, t.ownerId],
      foreignColumns: [kit.id, kit.ownerId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.modelId, t.ownerId],
      foreignColumns: [model.id, model.ownerId],
    }).onDelete("cascade"),
    // The migration makes this key DEFERRABLE INITIALLY DEFERRED, so a reorder can swap positions in one statement.
    unique("kit_model_kit_position_uq").on(t.kitId, t.position),
    index("kit_model_model_idx").on(t.modelId),
  ],
);

export const collection = pgTable(
  "collection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    searchTsv: tsvector("search_tsv").generatedAlwaysAs(
      sql`setweight(to_tsvector('polyshelf_simple', coalesce(name, '')), 'A') || setweight(to_tsvector('polyshelf_simple', coalesce(description, '')), 'C')`,
    ),
    visibility: collectionVisibility("visibility").notNull().default("private"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    index("collection_owner_idx").on(t.ownerId, t.createdAt),
    index("collection_search_tsv_idx").using("gin", t.searchTsv),
  ],
);

export const collectionItem = pgTable(
  "collection_item",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collection.id, { onDelete: "cascade" }),
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.modelId] }),
    index("collection_item_model_idx").on(t.modelId),
  ],
);

export const modelTag = pgTable(
  "model_tag",
  {
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.modelId, t.tagId] }),
    index("model_tag_tag_idx").on(t.tagId),
  ],
);

export const modelFile = pgTable(
  "model_file",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    kind: fileKind("kind").notNull(),
    storageKey: text("storage_key").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    sha256: text("sha256"),
    originalName: text("original_name"),
    status: uploadStatus("status").notNull().default("pending"),
    validationReport: jsonb("validation_report"),
  },
  (t) => [
    // One ready file for each model and kind. A replacement waits as a pending row.
    uniqueIndex("model_file_model_kind_uq")
      .on(t.modelId, t.kind)
      .where(sql`${t.status} = 'ready'`),
  ],
);

export const modelMedia = pgTable(
  "model_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    role: mediaRole("role").notNull(),
    storageKey: text("storage_key").notNull(),
    width: integer("width"),
    height: integer("height"),
    sort: integer("sort").notNull().default(0),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    status: uploadStatus("status").notNull().default("pending"),
  },
  (t) => [index("model_media_model_idx").on(t.modelId)],
);

export const modelEmbedding = pgTable(
  "model_embedding",
  {
    modelId: uuid("model_id")
      .primaryKey()
      .references(() => model.id, { onDelete: "cascade" }),
    embedding: vector("embedding", { dimensions: 1024 }).notNull(),
    embedModel: text("embed_model").notNull(),
    contentHash: text("content_hash").notNull(),
    embeddedAt: timestamp("embedded_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("model_embedding_hnsw_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export const modelRequest = pgTable(
  "model_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    apiKeyId: text("api_key_id"),
    title: text("title").notNull(),
    prompt: text("prompt").notNull().default(""),
    note: text("note").notNull().default(""),
    categoryId: uuid("category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    status: requestStatus("status").notNull().default("open"),
    claimedBy: text("claimed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    fulfilledModelId: uuid("fulfilled_model_id").references(() => model.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [index("model_request_status_idx").on(t.status)],
);

export const requestMedia = pgTable(
  "request_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => modelRequest.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    width: integer("width"),
    height: integer("height"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    status: uploadStatus("status").notNull().default("pending"),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    /** Set by the atomic claim in `completeRequestUpload`. It marks validation as the owner of the row. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("request_media_request_idx").on(t.requestId)],
);

export const modelReport = pgTable(
  "model_report",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    details: text("details").notNull().default(""),
    status: reportStatus("status").notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [index("model_report_status_idx").on(t.status)],
);

export const downloadEvent = pgTable(
  "download_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    modelId: uuid("model_id")
      .notNull()
      .references(() => model.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => modelFile.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    apiKeyId: text("api_key_id"),
    channel: downloadChannel("channel").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("download_event_model_idx").on(t.modelId)],
);

export const kitDownloadEvent = pgTable(
  "kit_download_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kitId: uuid("kit_id")
      .notNull()
      .references(() => kit.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    apiKeyId: text("api_key_id"),
    channel: downloadChannel("channel").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("kit_download_event_kit_idx").on(t.kitId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: text("actor_user_id").notNull(),
    apiKeyId: text("api_key_id"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_target_idx").on(t.targetType, t.targetId)],
);
