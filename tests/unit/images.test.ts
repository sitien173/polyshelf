import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { reencodeImage } from "@/worker/images";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

describe("reencodeImage", () => {
  it("returns WebP without EXIF for a PNG with EXIF", async () => {
    const source = fixture("reference.png");
    expect((await sharp(source).metadata()).exif).toBeDefined();
    const result = await reencodeImage(source);
    const meta = await sharp(result.webp).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(result.width).toBe(64);
    expect(result.height).toBe(48);
  });

  it("rejects SVG", async () => {
    await expect(reencodeImage(fixture("evil.svg"))).rejects.toThrow(
      /raster|svg/i,
    );
  });

  it("rejects a raster format that is not PNG, JPEG, or WebP", async () => {
    const gif = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#fff" },
    })
      .gif()
      .toBuffer();
    await expect(reencodeImage(gif)).rejects.toThrow(/PNG, JPEG, and WebP/);
    const tiff = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#fff" },
    })
      .tiff()
      .toBuffer();
    await expect(reencodeImage(tiff)).rejects.toThrow(/PNG, JPEG, and WebP/);
  });

  it("accepts JPEG and WebP", async () => {
    const base = sharp({
      create: { width: 8, height: 8, channels: 3, background: "#f00" },
    });
    expect(
      (await reencodeImage(await base.clone().jpeg().toBuffer())).width,
    ).toBe(8);
    expect(
      (await reencodeImage(await base.clone().webp().toBuffer())).width,
    ).toBe(8);
  });

  it("rejects an image above 8192 by 8192 pixels", async () => {
    const big = await sharp(Buffer.alloc(8200 * 8200), {
      raw: { width: 8200, height: 8200, channels: 1 },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await expect(reencodeImage(big)).rejects.toThrow(/pixel/i);
  });

  it("rejects non-image bytes", async () => {
    await expect(reencodeImage(Buffer.from("plain text"))).rejects.toThrow();
  });

  it("scales an image above 4096 px down to 4096 px", async () => {
    const big = await sharp({
      create: { width: 5000, height: 10, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    const result = await reencodeImage(big);
    expect(result.width).toBe(4096);
  });
});
