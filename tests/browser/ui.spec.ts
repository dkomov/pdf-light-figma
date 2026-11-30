import { test, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { fixture, imageSizes } from "../fixtures";
import catalog from "../../src/locales.json" with { type: "json" };
const frames = [
  { id: "1", name: "01 — Cover", width: 794, height: 1123 },
  { id: "2", name: "02 — Key findings", width: 794, height: 1123 },
  { id: "3", name: "03 — Recommendations", width: 794, height: 1123 },
];
async function boot(page: any) {
  const html = await readFile("dist/ui.html", "utf8");
  await page.setContent(html);
  await page.evaluate(() => {
    (window as any).requests = [];
    window.addEventListener("message", (e) => {
      if (e.data?.pluginMessage)
        (window as any).requests.push(e.data.pluginMessage);
    });
  });
}
async function send(page: any, m: unknown) {
  await page.evaluate(
    (m: unknown) =>
      window.postMessage(
        {
          pluginMessage: {
            pageName: "White papers",
            ...(m as object),
            channel: "__PDF_LIGHT_CHANNEL__",
          },
        },
        "*",
      ),
    m,
  );
}
test("all languages, dark mode, empty state and keyboard language switching", async ({
  page,
}) => {
  await boot(page);
  await expect(page.locator("#export")).toBeDisabled();
  await page.locator("#language").click();
  await page.getByRole("option", { name: "Русский RU" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await send(page, { type: "selection", revision: 1, frames });
  for (const lang of Object.keys(catalog.locales)) {
    await send(page, { type: "locale", locale: lang });
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(440);
    expect(
      await page
        .locator(".option")
        .evaluateAll((nodes) =>
          nodes.every((n) => n.scrollWidth <= n.clientWidth + 2),
        ),
    ).toBe(true);
  }
  await send(page, { type: "locale", locale: "en" });
  await page.screenshot({ path: "docs/ui-light.png", fullPage: true });
  await page.locator("html").evaluate((el) => el.classList.add("figma-dark"));
  await page.screenshot({ path: "docs/ui-dark.png", fullPage: true });
  await page.locator("#language").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
});
test("reorder, real PDF compression, cached download, and invalidation", async ({
  page,
}) => {
  await boot(page);
  await send(page, {
    type: "selection",
    revision: 1,
    frames: frames.slice(0, 1),
  });
  await page.locator('[data-group=ppi][data-value="72"]').click();
  await page.locator("#export").click();
  await page.waitForFunction(() =>
    (window as any).requests.some((r: any) => r.type === "export"),
  );
  const request = await page.evaluate(
    () =>
      (window as any).requests.findLast((r: any) => r.type === "export")
        .request,
  );
  const input = await fixture({ alpha: true });
  await send(page, {
    type: "pdf",
    request,
    revision: 1,
    index: 0,
    total: 1,
    name: "Cover",
    data: Array.from(input),
  });
  await send(page, { type: "exported", request, revision: 1 });
  await send(page, { type: "idle", request });
  await expect(page.locator("#export")).toHaveText("Download PDF", {
    timeout: 30000,
  });
  await page.locator("#export").click();
  const dl = page.waitForEvent("download");
  await send(page, { type: "validated", request, revision: 1 });
  const download = await dl;
  const path = await download.path();
  const output = new Uint8Array(await readFile(path!));
  expect(output.length).toBeLessThan(input.length);
  expect(
    (await imageSizes(output)).filter((i) => i.width === 180),
  ).toHaveLength(2);
  await writeFile("test-results/source.pdf", input);
  await writeFile("test-results/optimized.pdf", output);
  await send(page, { type: "selection", revision: 2, frames });
  await expect(page.locator("#export")).toHaveText("Export PDF");
  await page
    .getByRole("button", { name: "Move down: 01 — Cover", exact: true })
    .click();
  await expect(page.locator(".frame-name").first()).toHaveText(
    "02 — Key findings",
  );
});
test("stale results and cancellation cannot become downloadable", async ({
  page,
}) => {
  await boot(page);
  await send(page, { type: "selection", revision: 1, frames });
  await page.locator("#calculate").click();
  await page.waitForFunction(() =>
    (window as any).requests.some((r: any) => r.type === "export"),
  );
  const request = await page.evaluate(
    () =>
      (window as any).requests.findLast((r: any) => r.type === "export")
        .request,
  );
  await page.locator("#cancel").click();
  await send(page, { type: "exported", request, revision: 1 });
  await send(page, { type: "idle", request });
  await expect(page.locator("#export")).toHaveText("Export PDF");
  await expect(page.locator(".status")).toHaveText("Cancelled");
});

test("separate export produces a valid ZIP with unique filenames", async ({
  page,
}) => {
  await boot(page);
  await send(page, {
    type: "selection",
    revision: 1,
    frames: frames.slice(0, 2),
  });
  await page.locator("#merge").click();
  await page.locator("#export").click();
  await page.waitForFunction(() =>
    (window as any).requests.some((r: any) => r.type === "export"),
  );
  const request = await page.evaluate(
    () =>
      (window as any).requests.findLast((r: any) => r.type === "export")
        .request,
  );
  const input = await fixture({ width: 90, height: 60 });
  for (let i = 0; i < 2; i++)
    await send(page, {
      type: "pdf",
      request,
      revision: 1,
      index: i,
      total: 2,
      name: "Same name",
      data: Array.from(input),
    });
  await send(page, { type: "exported", request, revision: 1 });
  await send(page, { type: "idle", request });
  await expect(page.locator("#export")).toHaveText("Download ZIP");
  await page.locator("#export").click();
  const dl = page.waitForEvent("download");
  await send(page, { type: "validated", request, revision: 1 });
  const path = await (await dl).path();
  const { unzipSync } = await import("fflate");
  const files = unzipSync(new Uint8Array(await readFile(path!)));
  expect(Object.keys(files)).toEqual(["Same name.pdf", "Same name (2).pdf"]);
  const { PDFDocument } = await import("pdf-lib");
  for (const data of Object.values(files))
    expect((await PDFDocument.load(data)).getPageCount()).toBe(1);
});

test("a rejected native request can be retried", async ({ page }) => {
  await boot(page);
  await send(page, { type: "selection", revision: 1, frames });
  await page.locator("#export").click();
  await page.waitForFunction(() =>
    (window as any).requests.some((r: any) => r.type === "export"),
  );
  const request = await page.evaluate(
    () =>
      (window as any).requests.findLast((r: any) => r.type === "export")
        .request,
  );
  await send(page, { type: "error", request, code: "changed" });
  await expect(page.locator("#export")).toBeEnabled();
  await expect(page.locator(".status")).toHaveText(
    "The document changed. Calculate again.",
  );
});

test("selection arrives through a nested Figma-style host bridge", async ({
  page,
}) => {
  await page.setContent('<iframe id="bridge"></iframe>');
  const bridge = page.frames()[1];
  await bridge.setContent('<iframe id="plugin"></iframe>');
  const plugin = page.frames()[2];
  await plugin.setContent(await readFile("dist/ui.html", "utf8"));
  await page.evaluate((frames) => {
    const bridge =
      document.querySelector<HTMLIFrameElement>("#bridge")!.contentWindow!;
    const target =
      bridge.document.querySelector<HTMLIFrameElement>(
        "#plugin",
      )!.contentWindow!;
    target.postMessage(
      {
        pluginMessage: {
          type: "selection",
          revision: 1,
          frames,
          channel: "__PDF_LIGHT_CHANNEL__",
        },
      },
      "*",
    );
  }, frames);
  await expect(plugin.locator(".frame-name")).toHaveCount(3, { timeout: 1500 });
});

test("host messages with an incorrect run channel are ignored", async ({
  page,
}) => {
  await boot(page);
  await page.evaluate(
    (frames) =>
      window.postMessage(
        {
          pluginMessage: {
            type: "selection",
            revision: 1,
            frames,
            channel: "other-run",
          },
        },
        "*",
      ),
    frames,
  );
  await expect(page.locator("#export")).toBeDisabled();
  await send(page, { type: "selection", revision: 2, frames });
  await expect(page.locator(".frame-name")).toHaveCount(3);
});

test("window follows content height when frames are added and removed", async ({
  page,
}) => {
  await boot(page);
  // A large virtual screen keeps this test focused on content sizing; the host
  // controller separately tests the maximum height clamp.
  await page.evaluate(() =>
    Object.defineProperty(window.screen, "availHeight", {
      value: 1400,
      configurable: true,
    }),
  );
  const measured = () =>
    page.evaluate(() => ({
      height: Math.ceil(
        document.querySelector("#app")!.getBoundingClientRect().height,
      ),
      requested: (window as any).requests
        .filter((m: any) => m.type === "resize")
        .slice(-1)[0]?.height,
    }));
  await send(page, {
    type: "selection",
    revision: 1,
    frames: frames.slice(0, 1),
  });
  await expect
    .poll(async () => {
      const s = await measured();
      return s.requested === s.height;
    })
    .toBe(true);
  const one = await measured();
  await send(page, { type: "selection", revision: 2, frames });
  await expect
    .poll(async () => {
      const s = await measured();
      return s.requested === s.height && s.height > one.height;
    })
    .toBe(true);
  await send(page, {
    type: "selection",
    revision: 3,
    frames: frames.slice(0, 1),
  });
  await expect
    .poll(async () => {
      const s = await measured();
      return s.requested === one.height && s.height === one.height;
    })
    .toBe(true);
  await expect(page.locator("header,#close")).toHaveCount(0);
});

test("JPEG images with transparency shrink at all three PPI levels", async ({
  page,
}) => {
  await boot(page);
  const jpeg = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 600;
    const context = canvas.getContext("2d")!;
    const pixels = context.createImageData(900, 600);
    let seed = 923;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      pixels.data[i] = 80 + (seed >>> 26);
      pixels.data[i + 1] = 60 + (seed >>> 26);
      pixels.data[i + 2] = 150 + (seed >>> 26);
      pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), "image/jpeg", 0.98),
    );
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const input = await fixture({ alpha: true, jpeg: new Uint8Array(jpeg) });
  await send(page, {
    type: "selection",
    revision: 1,
    frames: frames.slice(0, 1),
  });
  const sizes: number[] = [];
  for (const ppi of [288, 144, 72]) {
    await page.locator(`[data-group=ppi][data-value="${ppi}"]`).click();
    await page.evaluate(() => {
      (window as any).requests = [];
    });
    await page.locator("#export").click();
    await page.waitForFunction(() =>
      (window as any).requests.some((r: any) => r.type === "export"),
    );
    const request = await page.evaluate(
      () =>
        (window as any).requests.findLast((r: any) => r.type === "export")
          .request,
    );
    await send(page, {
      type: "pdf",
      request,
      revision: 1,
      index: 0,
      total: 1,
      name: "Photo",
      data: Array.from(input),
    });
    await send(page, { type: "exported", request, revision: 1 });
    await send(page, { type: "idle", request });
    await expect(page.locator("#export")).toHaveText("Download PDF");
    await page.locator("#export").click();
    const download = page.waitForEvent("download");
    await send(page, { type: "validated", request, revision: 1 });
    const output = new Uint8Array(
      await readFile((await (await download).path())!),
    );
    const images = await imageSizes(output);
    expect(images).toHaveLength(2);
    expect(
      images.every((i) => i.width === ppi * 2.5 && i.height === (ppi * 5) / 3),
    ).toBe(true);
    expect(images.some((i) => i.mask)).toBe(true);
    expect(output.length).toBeLessThan(sizes[sizes.length - 1] ?? input.length);
    sizes.push(output.length);
  }
});

test("profile fingerprints work without browser crypto in an isolated iframe", async ({
  page,
}) => {
  const { build } = await import("esbuild");
  const bundle = await build({
    stdin: {
      contents:
        "import {profileFingerprint} from './src/color-profile';window.fingerprint=profileFingerprint;",
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2020",
  });
  await page.route("http://localhost/profile-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<iframe sandbox="allow-scripts" srcdoc="<!doctype html><p>Plugin iframe</p>"></iframe>',
    }),
  );
  await page.goto("http://localhost/profile-test");
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  await frame.evaluate(() =>
    Object.defineProperty(window, "crypto", {
      configurable: true,
      value: undefined,
    }),
  );
  await frame.addScriptTag({ content: bundle.outputFiles[0].text });
  const hashes = await frame.evaluate(() =>
    ["", "abc"].map((text) =>
      (window as any).fingerprint(new TextEncoder().encode(text)),
    ),
  );
  expect(hashes).toEqual([
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  ]);
});
