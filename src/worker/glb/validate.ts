import { createRequire } from "node:module";
import { ImageUtils } from "@gltf-transform/core";

export type GlbReport = {
  reasons: string[];
  vertices?: number;
  triangles?: number;
  validator?: {
    errors: number;
    warnings: number;
    messages: { code: string; message: string; pointer?: string }[];
  };
};

type ValidatorResult = {
  info: { totalVertexCount?: number; totalTriangleCount?: number };
  issues: {
    numErrors: number;
    numWarnings: number;
    messages: {
      code: string;
      message: string;
      severity: number;
      pointer?: string;
    }[];
  };
};

// gltf-validator ships no type declarations.
const validator = createRequire(import.meta.url)("gltf-validator") as {
  validateBytes(
    data: Uint8Array,
    options: {
      externalResourceFunction: (uri: string) => Promise<Uint8Array>;
      maxIssues?: number;
    },
  ): Promise<ValidatorResult>;
};

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const MAX_MESSAGES = 20;

type Gltf = {
  buffers?: { uri?: unknown }[];
  images?: { uri?: unknown; bufferView?: number; mimeType?: string }[];
  bufferViews?: { byteOffset?: number; byteLength: number }[];
};

function readChunks(buf: Buffer): { json: Gltf; bin: Buffer | null } | string {
  let json: Gltf | undefined;
  let bin: Buffer | null = null;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32LE(offset);
    const type = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + length > buf.length) return "A chunk is longer than the file";
    if (type === JSON_CHUNK && !json) {
      try {
        json = JSON.parse(buf.subarray(start, start + length).toString("utf8"));
      } catch {
        return "The JSON chunk is not valid JSON";
      }
    } else if (type === BIN_CHUNK && !bin) {
      bin = buf.subarray(start, start + length);
    }
    offset = start + length;
  }
  return json ? { json, bin } : "The file has no JSON chunk";
}

function hasExternalUri(json: Gltf): boolean {
  const external = (uri: unknown) =>
    uri !== undefined && !(typeof uri === "string" && uri.startsWith("data:"));
  return (
    (json.buffers ?? []).some((b) => external(b.uri)) ||
    (json.images ?? []).some((i) => external(i.uri))
  );
}

function largestTexture(json: Gltf, bin: Buffer | null): number {
  let largest = 0;
  for (const image of json.images ?? []) {
    if (image.bufferView === undefined || !bin) continue;
    const view = json.bufferViews?.[image.bufferView];
    if (!view) continue;
    const start = view.byteOffset ?? 0;
    const bytes = bin.subarray(start, start + view.byteLength);
    const mime = image.mimeType ?? "image/png";
    try {
      const [w, h] = ImageUtils.getSize(new Uint8Array(bytes), mime) ?? [0, 0];
      largest = Math.max(largest, w, h);
    } catch {
      // A broken image is reported by the validator.
    }
  }
  return largest;
}

export async function validateGlb(
  buf: Buffer,
  limits: { maxTextureSize: number; maxVertices: number },
): Promise<{ ok: boolean; report: GlbReport }> {
  const fail = (reason: string, extra: Partial<GlbReport> = {}) => ({
    ok: false,
    report: { reasons: [reason], ...extra },
  });

  if (buf.length < 20) return fail("The file is too short to be a GLB");
  if (buf.readUInt32LE(0) !== MAGIC) {
    return fail("The file does not start with the glTF magic bytes");
  }
  if (buf.readUInt32LE(4) !== 2) return fail("The glTF version is not 2");
  if (buf.readUInt32LE(8) !== buf.length) {
    return fail("The declared length differs from the file length");
  }

  const chunks = readChunks(buf);
  if (typeof chunks === "string") return fail(chunks);
  if (hasExternalUri(chunks.json)) {
    return fail("The file refers to an external uri in a buffer or image");
  }

  let result: ValidatorResult;
  try {
    result = await validator.validateBytes(
      new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      {
        externalResourceFunction: () =>
          Promise.reject(new Error("External resources are not allowed")),
        // 0 means no limit. A limit counts infos and hints too, and a truncated
        // report has no info block, so a valid file loses its vertex count.
        maxIssues: 0,
      },
    );
  } catch (error) {
    return fail(`The validator could not read the file: ${String(error)}`);
  }

  if (!result.info) return fail("The validator returned no model statistics");
  const reasons: string[] = [];
  const vertices = result.info.totalVertexCount ?? 0;
  const report: GlbReport = {
    reasons,
    vertices,
    triangles: result.info.totalTriangleCount ?? 0,
    validator: {
      errors: result.issues.numErrors,
      warnings: result.issues.numWarnings,
      messages: result.issues.messages
        .slice(0, MAX_MESSAGES)
        .map(({ code, message, pointer }) => ({ code, message, pointer })),
    },
  };
  if (result.issues.numErrors > 0) {
    const first = result.issues.messages.find((m) => m.severity === 0);
    reasons.push(
      `The glTF validator found ${result.issues.numErrors} errors${first ? `: ${first.message}` : ""}`,
    );
  }
  if (vertices > limits.maxVertices) {
    reasons.push(
      `The model has ${vertices} vertices, and the limit is ${limits.maxVertices}`,
    );
  }
  const texture = largestTexture(chunks.json, chunks.bin);
  if (texture > limits.maxTextureSize) {
    reasons.push(
      `A texture side is ${texture} px, and the limit is ${limits.maxTextureSize} px`,
    );
  }
  return { ok: reasons.length === 0, report };
}
