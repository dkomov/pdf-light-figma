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
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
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
  await page.locator("#reorder-1").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#reorder-1")).toBeFocused();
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

test("window height stays stable across modes, page counts and translations", async ({
  page,
}) => {
  await boot(page);
  // Force an observable screen-size change before testing the fixed size.
  const screenHeight = async (value: number) => {
    await page.evaluate((value) => {
      Object.defineProperty(window.screen, "availHeight", {
        value,
        configurable: true,
      });
      window.dispatchEvent(new Event("resize"));
    }, value);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as any).requests
              .filter((m: any) => m.type === "resize")
              .at(-1)?.height,
        ),
      )
      .toBe(Math.min(650, value - 160));
  };
  await screenHeight(720);
  await screenHeight(1400);
  const requestsBefore = await page.evaluate(
    () =>
      (window as any).requests.filter((m: any) => m.type === "resize").length,
  );
  await send(page, { type: "selection", revision: 1, frames });
  await page.locator("#mode-import").click();
  await expect(page.locator("#app-footer")).toBeInViewport();
  expect(
    await page
      .locator("#app")
      .evaluate((el) => el.getBoundingClientRect().height),
  ).toBe(650);
  await page.locator("#language").click();
  await page.locator('[data-locale="de"]').click();
  await page.locator("#mode-export").click();
  await send(page, { type: "selection", revision: 2, frames: [] });
  await page.locator("#mode-import").click();
  await page.waitForTimeout(100);
  expect(
    await page.evaluate(
      () =>
        (window as any).requests.filter((m: any) => m.type === "resize").length,
    ),
  ).toBe(requestsBefore);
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

test("section export groups pages, restricts reordering to each PDF and downloads real multipage files", async ({
  page,
}) => {
  await boot(page);
  const sections = [
    { id: "A", name: "Report" },
    { id: "B", name: "Report" },
    { id: "empty", name: "Empty" },
  ];
  const selected = [
    { ...frames[0], sectionId: "A", sectionName: "Report" },
    { ...frames[1], sectionId: "A", sectionName: "Report" },
    { ...frames[2], sectionId: "B", sectionName: "Report" },
    {
      ...frames[0],
      id: "4",
      name: "Last page",
      sectionId: "B",
      sectionName: "Report",
    },
  ];
  await send(page, {
    type: "selection",
    revision: 1,
    sections,
    frames: selected,
  });
  await expect(page.locator("#by-section")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.locator(".section-group")).toHaveCount(2);
  await expect(page.locator("#merge")).toHaveCount(0);
  await expect(page.locator("#filename")).toHaveValue("White papers - Report");
  await expect(page.locator(".footer")).toContainText("PDF: 2 · Pages: 4");
  await expect(page.locator(".warning")).toHaveText(
    "Empty sections skipped: 1",
  );
  await page.locator("#reorder-2").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".frame-name").nth(1)).toHaveText(frames[1].name);
  await page.locator("#reorder-1").dragTo(page.locator('.frame[data-id="2"]'));
  await expect(page.locator(".frame-name").first()).toHaveText(frames[1].name);
  await page.locator("#reorder-2").dragTo(page.locator('.frame[data-id="3"]'));
  await expect(page.locator(".frame-name").first()).toHaveText(frames[1].name);
  // Repeated selection notifications retain the user-defined order within groups.
  await send(page, {
    type: "selection",
    revision: 2,
    sections,
    frames: selected,
  });
  await expect(page.locator(".frame-name").first()).toHaveText(frames[1].name);
  for (const locale of Object.keys(catalog.locales)) {
    await send(page, { type: "locale", locale });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await expect(page.locator("#by-section")).toHaveAttribute(
      "aria-checked",
      "true",
    );
  }
  await send(page, { type: "locale", locale: "en" });
  await page.locator("html").evaluate((el) => el.classList.add("figma-dark"));
  await page.screenshot({
    path: "test-results/sections-dark.png",
    fullPage: true,
  });
  await page.locator("#export").click();
  await page.waitForFunction(() =>
    (window as any).requests.some((r: any) => r.type === "export"),
  );
  const request = await page.evaluate(() =>
    (window as any).requests.findLast((r: any) => r.type === "export"),
  );
  expect(request.ids).toEqual(["2", "1", "3", "4"]);
  const { PDFDocument } = await import("pdf-lib");
  for (const [index, id] of request.ids.entries()) {
    const f = selected.find((f) => f.id === id)!;
    const doc = await PDFDocument.create();
    doc.addPage([Number(id) * 100, 400]);
    await send(page, {
      type: "pdf",
      request: request.request,
      revision: 2,
      index,
      total: 4,
      name: f.name,
      sectionId: f.sectionId,
      sectionName: f.sectionName,
      data: Array.from(await doc.save()),
    });
  }
  await send(page, { type: "exported", request: request.request, revision: 2 });
  await send(page, { type: "idle", request: request.request });
  await expect(page.locator("#export")).toHaveText("Download ZIP");
  await page.locator("#export").click();
  const pending = page.waitForEvent("download");
  await send(page, {
    type: "validated",
    request: request.request,
    revision: 2,
  });
  const download = await pending;
  expect(download.suggestedFilename()).toBe("White papers - Report.zip");
  const { unzipSync } = await import("fflate");
  const files = unzipSync(
    new Uint8Array(await readFile((await download.path())!)),
  );
  expect(Object.keys(files)).toEqual([
    "White papers - Report.pdf",
    "White papers - Report (2).pdf",
  ]);
  expect(
    (await PDFDocument.load(files["White papers - Report.pdf"]))
      .getPages()
      .map((p) => p.getWidth()),
  ).toEqual([200, 100]);
  expect(
    (await PDFDocument.load(files["White papers - Report (2).pdf"]))
      .getPages()
      .map((p) => p.getWidth()),
  ).toEqual([300, 400]);
  await page.locator("#by-section").click();
  await expect(page.locator("#export")).toHaveText("Export PDF");
  await expect(page.locator("#merge")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".section-group")).toHaveCount(0);
  await expect(page.locator(".footer")).toContainText("PDF: 1 · Pages: 4");
  await page.locator("#merge").click();
  await expect(page.locator(".footer")).toContainText("PDF: 4 · Pages: 4");
});

test("empty sections, mixed selection and one-section output are represented without losing frames", async ({
  page,
}) => {
  await boot(page);
  const sections = [{ id: "S", name: '<Section & "name">' }];
  await send(page, { type: "selection", revision: 1, sections, frames: [] });
  await expect(page.locator("#export")).toBeDisabled();
  await expect(page.locator(".warning")).toHaveText(
    "Empty sections skipped: 1",
  );
  const grouped = {
    ...frames[0],
    sectionId: "S",
    sectionName: sections[0].name,
  };
  await send(page, {
    type: "selection",
    revision: 2,
    sections,
    frames: [grouped],
  });
  await expect(page.locator(".section-heading h3")).toHaveText(
    sections[0].name,
  );
  await expect(page.locator(".filename")).toContainText(".pdf");
  await send(page, {
    type: "selection",
    revision: 3,
    sections,
    frames: [grouped, frames[1]],
  });
  await expect(page.locator(".section-group")).toHaveCount(2);
  await expect(page.locator(".frame")).toHaveCount(2);
  await expect(page.locator(".footer")).toContainText("PDF: 2 · Pages: 2");
  await expect(page.locator(".filename")).toContainText(".zip");
  await page.locator("#filename").fill("My documents");
  await page.locator("#by-section").click();
  await expect(page.locator("#filename")).toHaveValue("My documents");
  await send(page, { type: "selection", revision: 4, frames });
  await expect(page.locator("#by-section")).toHaveCount(0);
  await expect(page.locator(".frame")).toHaveCount(3);
});

test("eye toggles retain rows, update numbering and survive reordering and revisions", async ({
  page,
}) => {
  await boot(page);
  await send(page, { type: "selection", revision: 1, frames });
  await expect(page.locator("[data-move]")).toHaveCount(0);
  await page.locator("#include-1").click();
  await expect(page.locator("#include-1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#include-1")).toBeFocused();
  await expect(page.locator(".frame")).toHaveCount(3);
  await expect(page.locator(".page-number")).toHaveText(["—", "01", "02"]);
  await expect(page.locator("#filename")).toHaveValue(
    "White papers - 02 — Key findings",
  );
  await expect(page.locator(".footer")).toContainText("PDF: 1 · Pages: 2");
  await page.locator("#reorder-1").dragTo(page.locator('.frame[data-id="3"]'));
  await expect(page.locator(".frame-name").last()).toHaveText(frames[0].name);
  await expect(page.locator("#include-1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await send(page, { type: "selection", revision: 2, frames });
  await expect(page.locator("#include-1")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.locator("#merge").click();
  await expect(page.locator(".footer")).toContainText("PDF: 2 · Pages: 2");
  await page.locator("#filename").fill("My report");
  await page.locator("#include-2").click();
  await expect(page.locator("#filename")).toHaveValue("My report");
  await page.locator("#include-3").click();
  await expect(page.locator(".footer")).toContainText("PDF: 0 · Pages: 0");
  await expect(page.locator("#export")).toBeDisabled();
  await expect(page.locator("#calculate")).toBeDisabled();
  await expect(page.locator(".warning")).toHaveText(
    "Include at least one page to export.",
  );
  for (const lang of Object.keys(catalog.locales)) {
    await send(page, { type: "locale", locale: lang });
    await expect(page.locator("#include-1")).toHaveAttribute(
      "aria-label",
      `${catalog.locales[lang as keyof typeof catalog.locales].includePage}: ${frames[0].name}`,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
  }
  await send(page, { type: "locale", locale: "en" });
  await page.locator("#include-2").click();
  await expect(page.locator("#export")).toBeEnabled();
  await page.locator("html").evaluate((el) => el.classList.add("figma-dark"));
  await page.screenshot({
    path: "test-results/page-exclusion-dark.png",
    fullPage: true,
  });
  // Removing a frame from selection clears its exclusion for a later selection.
  await send(page, { type: "selection", revision: 3, frames: frames.slice(1) });
  await send(page, { type: "selection", revision: 4, frames });
  await expect(page.locator("#include-1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#include-3")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

for (const mode of ["merged", "frames", "sections"] as const) {
  test(`excluded pages are absent from actual ${mode} downloads and cached results reset`, async ({
    page,
  }) => {
    await boot(page);
    const selected = frames.map((f, i) => ({
      ...f,
      sectionId: i < 2 ? "A" : "B",
      sectionName: i < 2 ? "Report" : "Appendix",
    }));
    await send(page, {
      type: "selection",
      revision: 1,
      frames: mode === "sections" ? selected : frames,
      ...(mode === "sections"
        ? {
            sections: [
              { id: "A", name: "Report" },
              { id: "B", name: "Appendix" },
            ],
          }
        : {}),
    });
    if (mode === "frames") await page.locator("#merge").click();
    // Entire second section is excluded; it must not produce an empty PDF.
    await page.locator("#include-3").click();
    await expect(page.locator(".footer")).toContainText(
      `PDF: ${mode === "frames" ? 2 : 1} · Pages: 2`,
    );
    if (mode === "sections") {
      await expect(page.locator(".section-heading small")).toHaveText([
        "Pages: 2",
        "Pages: 0",
      ]);
      await expect(page.locator(".filename")).toContainText(".pdf");
    }
    await page.locator("#export").click();
    await page.waitForFunction(() =>
      (window as any).requests.some((r: any) => r.type === "export"),
    );
    const request = await page.evaluate(() =>
      (window as any).requests.findLast((r: any) => r.type === "export"),
    );
    expect(request.ids).toEqual(["1", "2"]);
    await expect(page.locator("#include-1")).toBeDisabled();
    const { PDFDocument } = await import("pdf-lib");
    for (const [index, id] of request.ids.entries()) {
      const doc = await PDFDocument.create();
      doc.addPage([Number(id) * 100, 400]);
      await send(page, {
        type: "pdf",
        request: request.request,
        revision: 1,
        index,
        total: 2,
        ...selected[index],
        ...(mode === "sections"
          ? {}
          : { sectionId: undefined, sectionName: undefined }),
        data: Array.from(await doc.save()),
      });
    }
    await send(page, {
      type: "exported",
      request: request.request,
      revision: 1,
    });
    await send(page, { type: "idle", request: request.request });
    await expect(page.locator("#export")).toHaveText(
      mode === "frames" ? "Download ZIP" : "Download PDF",
    );
    await page.locator("#export").click();
    const pending = page.waitForEvent("download");
    await send(page, {
      type: "validated",
      request: request.request,
      revision: 1,
    });
    const bytes = new Uint8Array(
      await readFile((await (await pending).path())!),
    );
    if (mode === "frames") {
      const { unzipSync } = await import("fflate");
      const files = Object.values(unzipSync(bytes));
      expect(files).toHaveLength(2);
      expect(
        await Promise.all(
          files.map(async (b) =>
            (await PDFDocument.load(b)).getPage(0).getWidth(),
          ),
        ),
      ).toEqual([100, 200]);
    } else {
      expect(
        (await PDFDocument.load(bytes)).getPages().map((p) => p.getWidth()),
      ).toEqual([100, 200]);
    }
    await expect(page.locator(".size")).not.toHaveText("—");
    await page.locator("#include-3").click();
    await expect(page.locator("#export")).toHaveText("Export PDF");
    await expect(page.locator(".size")).toHaveText("—");
    await expect(page.locator(".footer")).toContainText(
      `PDF: ${mode === "frames" ? 3 : mode === "sections" ? 2 : 1} · Pages: 3`,
    );
  });
}

test("eye toggles and thumbnail updates preserve a long list and window scroll position", async ({
  page,
}) => {
  await boot(page);
  const many = Array.from({ length: 30 }, (_, i) => ({
    ...frames[0],
    id: String(i + 1),
    name: `Page ${i + 1}`,
  }));
  await send(page, { type: "selection", revision: 1, frames: many });
  const list = page.locator(".frames");
  await list.evaluate((el) => {
    el.scrollTop = 850;
  });
  await page.evaluate(() => window.scrollTo(0, 60));
  const before = await page.evaluate(() => ({
    list: document.querySelector(".frames")!.scrollTop,
    window: window.scrollY,
  }));
  expect(before.list).toBeGreaterThan(500);
  expect(before.window).toBeGreaterThan(0);
  // A real click near the bottom of the scrolled list (no scripted click).
  await page.locator("#include-19").click();
  await expect(page.locator("#include-19")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const position = () =>
    page.evaluate(() => ({
      list: document.querySelector(".frames")!.scrollTop,
      window: window.scrollY,
    }));
  await expect.poll(position).toEqual(before);
  await expect(page.locator("#include-19")).toBeFocused();
  await page.locator("#include-19").click();
  await expect(page.locator("#include-19")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(position).toEqual(before);
  await send(page, { type: "thumbnail", revision: 1, id: "19", data: [] });
  await expect(page.locator('.frame[data-id="19"] img.thumbnail')).toHaveCount(
    1,
  );
  await expect.poll(position).toEqual(before);
  await send(page, { type: "locale", locale: "ru" });
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect.poll(position).toEqual(before);
  await page.locator("html").evaluate((el) => el.classList.add("figma-dark"));
  await page.screenshot({ path: "test-results/scroll-position-dark.png" });
});

test("4:5 window has reserved visible scrollbars in both themes and fits short screens", async ({
  page,
}) => {
  await boot(page);
  await page.evaluate(() => {
    Object.defineProperty(window.screen, "availHeight", {
      value: 720,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).requests
            .filter((m: any) => m.type === "resize")
            .at(-1)?.height,
      ),
    )
    .toBe(560);
  await page.evaluate(() => {
    Object.defineProperty(window.screen, "availHeight", {
      value: 1400,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
  });
  await send(page, {
    type: "selection",
    revision: 1,
    frames: Array.from({ length: 12 }, (_, i) => ({
      ...frames[0],
      id: String(i),
      name: `Page ${i}`,
    })),
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).requests
            .filter((m: any) => m.type === "resize")
            .slice(-1)[0]?.height,
      ),
    )
    .toBe(650);
  for (const dark of [false, true]) {
    await page
      .locator("html")
      .evaluate((el, dark) => el.classList.toggle("figma-dark", dark), dark);
    for (const selector of ["html", ".frames"]) {
      const metrics = await page.locator(selector).evaluate((el) => ({
        overflow: getComputedStyle(el).overflowY,
        bar: getComputedStyle(el, "::-webkit-scrollbar").width,
        thumb: getComputedStyle(el, "::-webkit-scrollbar-thumb")
          .backgroundColor,
        gutter:
          el === document.documentElement
            ? window.innerWidth - el.clientWidth
            : (el as HTMLElement).offsetWidth - el.clientWidth,
      }));
      expect(metrics.overflow).toBe("scroll");
      expect(metrics.bar).toBe("10px");
      expect(metrics.gutter).toBe(10);
      expect(metrics.thumb).not.toBe("rgba(0, 0, 0, 0)");
    }
  }
  await page.evaluate(() => {
    Object.defineProperty(window.screen, "availHeight", {
      value: 720,
      configurable: true,
    });
    window.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).requests
            .filter((m: any) => m.type === "resize")
            .slice(-1)[0]?.height,
      ),
    )
    .toBe(560);
});
