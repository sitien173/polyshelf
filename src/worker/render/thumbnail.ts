import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import sharp from "sharp";

const SIZE = 1024;
const TIMEOUT_MS = 30_000;
const ORIGIN = "http://model-viewer.local";

const viewerScript = createRequire(import.meta.url).resolve(
  "@google/model-viewer/dist/model-viewer.min.js",
);

export type RequestObserver = (url: string, allowed: boolean) => void;

/**
 * Renders the GLB in headless Chromium and returns a 1024 by 1024 WebP.
 * The page gets only three in-memory routes. Chromium aborts every other
 * request, so the render cannot reach the network or the file system.
 * `observe` is for tests. It sees each request and the decision.
 */
export async function renderThumbnail(
  glb: Buffer,
  observe?: RequestObserver,
): Promise<Buffer> {
  const [html, script] = await Promise.all([
    readFile(new URL("./viewer.html", import.meta.url)),
    readFile(viewerScript),
  ]);
  const routes = new Map<string, { body: Buffer; contentType: string }>([
    [`${ORIGIN}/`, { body: html, contentType: "text/html; charset=utf-8" }],
    [
      `${ORIGIN}/model-viewer.min.js`,
      { body: script, contentType: "text/javascript" },
    ],
    [`${ORIGIN}/model.glb`, { body: glb, contentType: "model/gltf-binary" }],
  ]);

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--disable-dev-shm-usage",
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: SIZE, height: SIZE },
      deviceScaleFactor: 1,
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT_MS);
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      const hit = routes.get(url);
      observe?.(url, Boolean(hit));
      if (hit) {
        await route.fulfill({ status: 200, ...hit });
      } else {
        await route.abort("blockedbyclient");
      }
    });

    await page.goto(`${ORIGIN}/`, { timeout: TIMEOUT_MS });
    await page.waitForFunction(
      () => (window as unknown as { __state: string }).__state !== "loading",
      undefined,
      { timeout: TIMEOUT_MS },
    );
    const failure = await page.evaluate(() => {
      const w = window as unknown as { __state: string; __error?: string };
      return w.__state === "error" ? (w.__error ?? "load error") : null;
    });
    if (failure)
      throw new Error(`The viewer could not load the model: ${failure}`);
    // Two frames let the renderer draw the loaded model before the capture.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const png = await page.screenshot({
      type: "png",
      clip: { x: 0, y: 0, width: SIZE, height: SIZE },
      timeout: TIMEOUT_MS,
    });
    return await sharp(png).resize(SIZE, SIZE).webp({ quality: 85 }).toBuffer();
  } finally {
    await browser.close();
  }
}
