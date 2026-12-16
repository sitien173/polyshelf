import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderThumbnail } from "@/worker/render/thumbnail";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

describe("renderThumbnail", () => {
  it("renders a 1024 by 1024 WebP of the cube with no external request", async () => {
    const seen: { url: string; allowed: boolean }[] = [];
    const webp = await renderThumbnail(fixture("cube.glb"), (url, allowed) =>
      seen.push({ url, allowed }),
    );
    expect(webp.length).toBeGreaterThan(0);
    const meta = await sharp(webp).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(1024);
    expect(meta.height).toBe(1024);
    // The model must show: the picture holds more than one flat color.
    const { channels } = await sharp(webp).stats();
    expect(channels.some((c) => c.max - c.min > 20)).toBe(true);

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.allowed)).toBe(true);
    expect(
      seen.every((r) => r.url.startsWith("http://model-viewer.local/")),
    ).toBe(true);
  });

  it("aborts a request to an external uri", async () => {
    const seen: { url: string; allowed: boolean }[] = [];
    // This GLB asks for https://example.invalid/outside.png. The render may
    // finish or fail, but the request must never leave the page.
    await renderThumbnail(fixture("external-uri.glb"), (url, allowed) =>
      seen.push({ url, allowed }),
    ).catch(() => undefined);
    const external = seen.filter((r) => r.url.includes("example.invalid"));
    expect(external.length).toBeGreaterThan(0);
    expect(external.every((r) => !r.allowed)).toBe(true);
  });
});
