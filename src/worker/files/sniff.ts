import type { fileKind } from "@/server/db/schema";

export type FileKind = (typeof fileKind.enumValues)[number];

const EXTENSION: Record<FileKind, string> = {
  glb: "glb",
  fbx: "fbx",
  obj: "obj",
  stl: "stl",
  usdz: "usdz",
  zip: "zip",
};

const ZIP_HEADERS = [
  [0x50, 0x4b, 0x03, 0x04],
  [0x50, 0x4b, 0x05, 0x06],
];
const FBX_MAGIC = "Kaydara FBX Binary  \0";
const STL_BINARY_MIN = 84;
const STL_TRIANGLE_BYTES = 50;

const startsWith = (head: Buffer, bytes: number[]) =>
  bytes.every((byte, i) => head[i] === byte);

/** True when the bytes hold text: no NUL and few control characters. */
function looksLikeText(head: Buffer): boolean {
  if (head.length === 0) return false;
  let control = 0;
  for (const byte of head) {
    if (byte === 0) return false;
    if (byte < 9 || (byte > 13 && byte < 32)) control++;
  }
  return control / head.length < 0.01;
}

/**
 * `head` holds the first bytes of the file. `size` is the full file length,
 * and a binary STL needs it. It defaults to the length of `head`.
 */
export function sniffFile(
  kind: FileKind,
  filename: string,
  head: Buffer,
  size = head.length,
): { ok: boolean; reason?: string } {
  const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  if (filename.lastIndexOf(".") < 0 || extension !== EXTENSION[kind]) {
    return { ok: false, reason: `The extension must be .${EXTENSION[kind]}` };
  }
  const bad = (reason: string) => ({ ok: false, reason });

  switch (kind) {
    case "zip":
    case "usdz":
      return ZIP_HEADERS.some((bytes) => startsWith(head, bytes))
        ? { ok: true }
        : bad(`The file is not a zip archive, so it is not a valid ${kind}`);
    case "glb":
      return head.subarray(0, 4).toString("latin1") === "glTF"
        ? { ok: true }
        : bad("The file does not start with the glTF magic bytes");
    case "fbx":
      return head.subarray(0, FBX_MAGIC.length).toString("latin1") === FBX_MAGIC
        ? { ok: true }
        : bad("Only binary FBX files are accepted");
    case "stl":
      if (
        head.subarray(0, 5).toString("latin1") === "solid" &&
        looksLikeText(head.subarray(0, 512))
      ) {
        return { ok: true };
      }
      if (head.length < STL_BINARY_MIN) {
        return bad("The file is too short to be an STL");
      }
      return size ===
        STL_BINARY_MIN + STL_TRIANGLE_BYTES * head.readUInt32LE(80)
        ? { ok: true }
        : bad("The binary STL length does not match its triangle count");
    case "obj":
      return looksLikeText(head)
        ? { ok: true }
        : bad("An OBJ file must be text");
  }
}
