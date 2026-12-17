import { basename } from "node:path";
import { z } from "zod";
import type { Db } from "@/server/db/client";
import {
  canSeeRequestNote,
  listReadyRequestImages,
  type ModelRequest,
} from "@/server/services/requests";
import {
  collectionModelsInput,
  createCategoryInput,
  createCollectionInput,
  createKitInput,
  createModelInput,
  createRequestInput,
  createUploadInput,
  downloadQuery,
  fulfillRequestInput,
  kitModelsInput,
  listCollectionsQuery,
  listKitsQuery,
  listModelsQuery,
  listMyModelsQuery,
  listRequestsQuery,
  listTagsQuery,
  relatedQuery,
  reorderKitModelsInput,
  reportInput,
  requestImageInput,
  searchPageQuery,
  searchQuery,
  setThumbnailInput,
  updateCollectionInput,
  updateKitInput,
  updateModelInput,
  updateRequestInput,
} from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";
import type { Storage } from "@/server/storage/s3";

const IMAGE_URL_SECONDS = 300;

export type RequestView = Omit<ModelRequest, "apiKeyId" | "note"> & {
  note?: string;
  images: {
    id: string;
    url: string;
    width: number | null;
    height: number | null;
  }[];
};

/**
 * The view of a request for one viewer. It leaves out the id of the key that
 * made it. The note stays only for the requester, the claimer, and admins.
 */
export async function requestView(
  row: ModelRequest,
  viewer: Actor | null,
  storage: Storage,
  db: Db,
): Promise<RequestView> {
  const { apiKeyId: _apiKeyId, note, ...view } = row;
  const images = await listReadyRequestImages(db, row.id);
  return {
    ...view,
    ...(canSeeRequestNote(row, viewer) ? { note } : {}),
    images: await Promise.all(
      images.map(async (image) => ({
        id: image.id,
        url: await storage.presignGet(
          image.storageKey,
          basename(image.storageKey),
          IMAGE_URL_SECONDS,
        ),
        width: image.width,
        height: image.height,
      })),
    ),
  };
}

const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

type Route = {
  path: string;
  method: "get" | "post" | "put" | "patch" | "delete";
  summary: string;
  auth: "public" | "read" | "write";
  query?: z.ZodType;
  body?: z.ZodType;
  success: string;
  /** Other documented answers, by status code. */
  extra?: Record<string, object>;
};

const ROUTES: Route[] = [
  {
    path: "/models",
    method: "get",
    summary: "List models",
    auth: "public",
    query: listModelsQuery,
    success: "200",
  },
  {
    path: "/models",
    method: "post",
    summary: "Create a model",
    auth: "write",
    body: createModelInput,
    success: "201",
  },
  {
    path: "/models/search",
    method: "get",
    summary: "Hybrid search. Each result has a snippet and highlights",
    auth: "public",
    query: searchQuery,
    success: "200",
  },
  {
    path: "/models/{id}",
    method: "get",
    summary: "Get a model",
    auth: "public",
    success: "200",
  },
  {
    path: "/models/{id}",
    method: "patch",
    summary: "Edit own model",
    auth: "write",
    body: updateModelInput,
    success: "200",
  },
  {
    path: "/models/{id}",
    method: "delete",
    summary: "Delete own model",
    auth: "write",
    success: "204",
  },
  {
    path: "/models/{id}/files",
    method: "post",
    summary: "Get a presigned PUT URL for a file or an image",
    auth: "write",
    body: createUploadInput,
    success: "201",
  },
  {
    path: "/models/{id}/files/{fileId}/complete",
    method: "post",
    summary:
      "Complete an upload and queue validation. The fileId is the uploadId.",
    auth: "write",
    success: "200",
  },
  {
    path: "/me/models",
    method: "get",
    summary: "List own models, with an optional status filter",
    auth: "read",
    query: listMyModelsQuery,
    success: "200",
  },
  {
    path: "/models/{id}/files/{fileId}",
    method: "get",
    summary:
      "Get the state of an upload of own model. The fileId is the uploadId.",
    auth: "read",
    success: "200",
  },
  {
    path: "/models/{id}/files/{fileId}",
    method: "delete",
    summary:
      "Delete a file of own model. The last ready GLB leaves the model as a draft.",
    auth: "write",
    success: "204",
  },
  {
    path: "/models/{id}/media/{mediaId}",
    method: "delete",
    summary: "Delete an image of own model",
    auth: "write",
    success: "204",
  },
  {
    path: "/models/{id}/thumbnail",
    method: "put",
    summary: "Set the thumbnail of own model to one of its ready images",
    auth: "write",
    body: setThumbnailInput,
    success: "200",
  },
  {
    path: "/models/{id}/download",
    method: "get",
    summary: "Get a presigned download URL that expires in 5 minutes",
    auth: "read",
    query: downloadQuery,
    success: "200",
  },
  {
    path: "/models/{id}/related",
    method: "get",
    summary: "List related models",
    auth: "public",
    query: relatedQuery,
    success: "200",
  },
  {
    path: "/models/{id}/reports",
    method: "post",
    summary: "Report a model",
    auth: "write",
    body: reportInput,
    success: "201",
  },
  {
    path: "/categories",
    method: "get",
    summary: "List categories",
    auth: "public",
    success: "200",
  },
  {
    path: "/categories",
    method: "post",
    summary: "Create a category or return the existing one",
    auth: "write",
    body: createCategoryInput,
    success: "200",
  },
  {
    path: "/tags",
    method: "get",
    summary: "List tags",
    auth: "public",
    query: listTagsQuery,
    success: "200",
  },
  {
    path: "/requests",
    method: "get",
    summary: "List requests",
    auth: "public",
    query: listRequestsQuery,
    success: "200",
  },
  {
    path: "/requests",
    method: "post",
    summary: "Create a request",
    auth: "write",
    body: createRequestInput,
    success: "201",
  },
  {
    path: "/requests/{id}",
    method: "get",
    summary: "Get a request",
    auth: "public",
    success: "200",
  },
  {
    path: "/requests/{id}",
    method: "patch",
    summary: "Edit own open request",
    auth: "write",
    body: updateRequestInput,
    success: "200",
  },
  {
    path: "/requests/{id}/images",
    method: "post",
    summary: "Add a reference image to own open request",
    auth: "write",
    body: requestImageInput,
    success: "201",
  },
  {
    path: "/requests/{id}/images/{imageId}/complete",
    method: "post",
    summary: "Finish a reference image upload",
    auth: "write",
    success: "200",
  },
  {
    path: "/requests/{id}/claim",
    method: "post",
    summary: "Claim an open request",
    auth: "write",
    success: "200",
  },
  {
    path: "/requests/{id}/fulfill",
    method: "post",
    summary: "Fulfill a claimed request with a model",
    auth: "write",
    body: fulfillRequestInput,
    success: "200",
  },
  {
    path: "/requests/{id}/cancel",
    method: "post",
    summary: "Cancel a request",
    auth: "write",
    success: "200",
  },
  {
    path: "/kits",
    method: "get",
    summary: "List kits. Use owner=me for your own kits",
    auth: "public",
    query: listKitsQuery,
    success: "200",
  },
  {
    path: "/kits",
    method: "post",
    summary: "Create a kit",
    auth: "write",
    body: createKitInput,
    success: "201",
  },
  {
    path: "/kits/search",
    method: "get",
    summary: "Search public kits",
    auth: "public",
    query: searchPageQuery,
    success: "200",
  },
  {
    path: "/kits/{id}",
    method: "get",
    summary: "Get a kit",
    auth: "public",
    success: "200",
  },
  {
    path: "/kits/{id}",
    method: "patch",
    summary: "Edit own kit",
    auth: "write",
    body: updateKitInput,
    success: "200",
  },
  {
    path: "/kits/{id}",
    method: "delete",
    summary: "Delete own kit",
    auth: "write",
    success: "204",
  },
  {
    path: "/kits/{id}/models",
    method: "post",
    summary: "Add models to own kit",
    auth: "write",
    body: kitModelsInput,
    success: "200",
  },
  {
    path: "/kits/{id}/models",
    method: "delete",
    summary: "Remove models from own kit",
    auth: "write",
    body: kitModelsInput,
    success: "200",
  },
  {
    path: "/kits/{id}/models",
    method: "put",
    summary: "Set the full order of the models of own kit",
    auth: "write",
    body: reorderKitModelsInput,
    success: "200",
  },
  {
    path: "/collections",
    method: "get",
    summary: "List your own collections, including private ones",
    auth: "read",
    query: listCollectionsQuery,
    success: "200",
  },
  {
    path: "/collections",
    method: "post",
    summary: "Create a collection. The default visibility is private",
    auth: "write",
    body: createCollectionInput,
    success: "201",
  },
  {
    path: "/collections/search",
    method: "get",
    summary: "Search public collections",
    auth: "public",
    query: searchPageQuery,
    success: "200",
  },
  {
    path: "/collections/{id}",
    method: "get",
    summary:
      "Get a collection with its visible members. A private collection is 404 for everyone except its owner and admins",
    auth: "public",
    query: listCollectionsQuery,
    success: "200",
  },
  {
    path: "/collections/{id}",
    method: "patch",
    summary: "Edit own collection",
    auth: "write",
    body: updateCollectionInput,
    success: "200",
  },
  {
    path: "/collections/{id}",
    method: "delete",
    summary: "Delete own collection for good",
    auth: "write",
    success: "204",
  },
  {
    path: "/collections/{id}/models",
    method: "post",
    summary: "Add models that you can see to own collection",
    auth: "write",
    body: collectionModelsInput,
    success: "200",
  },
  {
    path: "/collections/{id}/models",
    method: "delete",
    summary: "Remove models from own collection",
    auth: "write",
    body: collectionModelsInput,
    success: "200",
  },
  {
    path: "/kits/{id}/download",
    method: "get",
    summary:
      "Get a presigned URL of the kit ZIP. While the ZIP builds, the answer is 202 with Retry-After. A failed build is 409",
    auth: "read",
    success: "200",
    extra: {
      "202": {
        description:
          "The ZIP is building. Call again after the Retry-After delay.",
        headers: {
          "Retry-After": {
            description: "Seconds to wait before the next call.",
            schema: { type: "integer", const: 30 },
          },
        },
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: { status: { type: "string", const: "building" } },
              required: ["status"],
            },
          },
        },
      },
      "409": {
        description: "The build failed. Change the kit and call again.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                status: { type: "string", const: "failed" },
                reason: { type: "string" },
              },
              required: ["status", "reason"],
            },
          },
        },
      },
    },
  },
  {
    path: "/openapi.json",
    method: "get",
    summary: "This document",
    auth: "public",
    success: "200",
  },
];

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _$schema, ...rest } = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return rest;
}

function queryParameters(schema: z.ZodType) {
  const json = jsonSchema(schema) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  return Object.entries(json.properties ?? {}).map(([name, value]) => ({
    name,
    in: "query",
    required: json.required?.includes(name) ?? false,
    schema: value,
  }));
}

/** OpenAPI 3.1 document. Bodies and query parameters come from the Zod schemas. */
export function buildOpenApi(): object {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of ROUTES) {
    const pathParams = [...route.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    }));
    const parameters = [
      ...pathParams,
      ...(route.query ? queryParameters(route.query) : []),
    ];
    paths[route.path] ??= {};
    paths[route.path][route.method] = {
      summary: route.summary,
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(route.body
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": { schema: jsonSchema(route.body) },
              },
            },
          }
        : {}),
      ...(route.auth === "public" ? {} : { security: [{ bearer: [] }] }),
      responses: {
        [route.success]: { description: "Success" },
        ...route.extra,
        default: {
          description: "Error",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Error" },
            },
          },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Polyshelf REST API", version: "1.0.0" },
    servers: [{ url: "/api/v1" }],
    paths,
    components: {
      securitySchemes: {
        bearer: {
          type: "http",
          scheme: "bearer",
          description:
            "Send the API key as `Authorization: Bearer <key>`. The API never reads a key from the URL. Write routes need a read+write key.",
        },
      },
      schemas: { Error: jsonSchema(errorBody) },
    },
  };
}
