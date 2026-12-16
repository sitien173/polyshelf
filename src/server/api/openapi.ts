import { z } from "zod";
import type { ModelRequest } from "@/server/services/requests";
import {
  createCategoryInput,
  createModelInput,
  createRequestInput,
  createUploadInput,
  downloadQuery,
  fulfillRequestInput,
  listModelsQuery,
  listRequestsQuery,
  listTagsQuery,
  relatedQuery,
  reportInput,
  searchQuery,
  updateModelInput,
} from "@/server/services/schemas";

/** The public view of a request. It leaves out the id of the key that made it. */
export function requestView(row: ModelRequest): Omit<ModelRequest, "apiKeyId"> {
  const { apiKeyId: _apiKeyId, ...view } = row;
  return view;
}

const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

type Route = {
  path: string;
  method: "get" | "post" | "patch" | "delete";
  summary: string;
  auth: "public" | "read" | "write";
  query?: z.ZodType;
  body?: z.ZodType;
  success: string;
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
    summary: "Hybrid search",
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
    info: { title: "Model Library REST API", version: "1.0.0" },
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
