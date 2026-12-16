import sharp from "sharp";

const MAX_SIDE = 4096;
const RASTER = new Set(["png", "jpeg", "webp"]);
const MAX_PIXELS = 8192 * 8192;

/** True when the first bytes are a PNG, JPEG, or WebP signature. */
function hasRasterMagic(buf: Buffer): boolean {
  const png = buf
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const webp =
    buf.subarray(0, 4).toString("latin1") === "RIFF" &&
    buf.subarray(8, 12).toString("latin1") === "WEBP";
  return png || jpeg || webp;
}

/**
 * Decodes a PNG, JPEG, or WebP image and encodes it again as WebP. The output
 * has no metadata, and no side is longer than 4096 px.
 */
export async function reencodeImage(
  buf: Buffer,
): Promise<{ webp: Buffer; width: number; height: number }> {
  const head = buf.subarray(0, 512).toString("utf8").trimStart().toLowerCase();
  if (head.startsWith("<svg") || head.startsWith("<?xml")) {
    throw new Error("SVG images are not accepted, only raster images");
  }
  if (!hasRasterMagic(buf)) {
    throw new Error("Only PNG, JPEG, and WebP raster images are accepted");
  }
  const meta = await sharp(buf, { limitInputPixels: MAX_PIXELS }).metadata();
  if (!meta.format || !RASTER.has(meta.format)) {
    throw new Error("Only PNG, JPEG, and WebP raster images are accepted");
  }
  const { data, info } = await sharp(buf, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  return { webp: data, width: info.width, height: info.height };
}
