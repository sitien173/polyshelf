import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import sharp from "sharp";

const dir = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "tests",
  "fixtures",
);
mkdirSync(dir, { recursive: true });

function withImageUri(glb: Buffer, uri: string): Buffer {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
  json.images = [{ uri, mimeType: "image/png" }];
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4 !== 0) text += " ";
  const jsonBytes = Buffer.from(text);
  const rest = glb.subarray(20 + jsonLength);
  const head = Buffer.alloc(20);
  head.write("glTF", 0, "latin1");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + jsonBytes.length + rest.length, 8);
  head.writeUInt32LE(jsonBytes.length, 12);
  head.write("JSON", 16, "latin1");
  return Buffer.concat([head, jsonBytes, rest]);
}

function sculta(file: string, script: string): void {
  execFileSync("sculta", ["eval", "--strict", "--out", join(dir, file)], {
    input: script,
    stdio: ["pipe", "inherit", "inherit"],
  });
}

sculta("cube.glb", 'units("mm")\ncube = box(20, 20, 20)\n');
sculta(
  "chair.glb",
  [
    'units("mm")',
    "seat = box(40, 40, 4) | move(0, 0, 40)",
    "back = box(40, 4, 40) | move(0, -18, 62)",
    "legs = [box(4, 4, 38) | move(x, y, 19) for (x, y) in [(-18,-18),(18,-18),(-18,18),(18,18)]]",
    "chair = union([seat, back] + legs)",
    "",
  ].join("\n"),
);

// A GLB whose image points to an external file. The validator must reject it.
// glTF-Transform drops a texture URI when it has no image data, so the script
// adds the `uri` to the JSON chunk of the written file.
const doc = new Document();
const buffer = doc.createBuffer();
const position = doc
  .createAccessor()
  .setType("VEC3")
  .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
  .setBuffer(buffer);
const prim = doc.createPrimitive().setAttribute("POSITION", position);
const texture = doc.createTexture("external").setMimeType("image/png");
prim.setMaterial(doc.createMaterial("m").setBaseColorTexture(texture));
const mesh = doc.createMesh("tri").addPrimitive(prim);
doc.createScene("s").addChild(doc.createNode("n").setMesh(mesh));
writeFileSync(
  join(dir, "external-uri.glb"),
  withImageUri(
    Buffer.from(await new NodeIO().writeBinary(doc)),
    "https://example.invalid/outside.png",
  ),
);

writeFileSync(
  join(dir, "not-a-glb.glb"),
  "This is plain text, not a binary glTF file.\n",
);

await sharp({
  create: {
    width: 64,
    height: 48,
    channels: 3,
    background: { r: 200, g: 80, b: 40 },
  },
})
  .withExif({ IFD0: { Copyright: "fixture-exif-marker" } })
  .png()
  .toFile(join(dir, "reference.png"));

writeFileSync(
  join(dir, "evil.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>Evil</title><script>alert(1)</script><rect width="10" height="10"/></svg>\n',
);
