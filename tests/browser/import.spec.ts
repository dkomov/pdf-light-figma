import { test, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb, PDFName } from "pdf-lib";
import { fixture } from "../fixtures";
async function boot(page: any, auto = true) {
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.setContent(await readFile("dist/ui.html", "utf8"));
  await page.evaluate((auto: boolean) => {
    const w = window as any;
    w.importMessages = [];
    w.hostMessages = [];
    w.imported = [];
    window.addEventListener("message", (e) => {
      const m = e.data?.pluginMessage;
      if (m?.type) w.hostMessages.push(m);
      if (!m?.type?.startsWith("import-")) return;
      w.importMessages.push(m);
      if (!auto) return;
      const reply = (type: string, extra = {}) =>
        window.postMessage(
          {
            pluginMessage: {
              channel: "__PDF_LIGHT_CHANNEL__",
              type,
              job: m.job,
              ...extra,
            },
          },
          "*",
        );
      if (m.type === "import-begin") reply("import-ready");
      if (m.type === "import-page") {
        w.imported.push(m.page);
        reply("import-page-done", { index: m.index });
      }
      if (m.type === "import-finish")
        reply("import-done", {
          count: w.imported.length,
          fonts: [],
          fallback: w.imported
            .filter((p: any) => p.fallback)
            .map((p: any) => p.number),
        });
    });
  }, auto);
  await page.locator("#mode-import").click();
  return errors;
}
async function upload(page: any, bytes: Uint8Array, name = "Report.pdf") {
  await page.locator("#import-file").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator("#import-start")).toBeEnabled({ timeout: 30000 });
}
test("PDF fixture imports editable text, vectors and a separate raster image without network", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const errors = await boot(page);
  await upload(page, await fixture({ width: 90, height: 60 }));
  await page.locator("#import-start").click();
  await expect(page.locator(".import-report")).toContainText(
    "Imported pages: 1",
    { timeout: 30000 },
  );
  const pages = await page.evaluate(() => (window as any).imported);
  await writeFile(
    "test-results/import-model.json",
    JSON.stringify(pages, null, 2),
  );
  expect(pages[0].fallback).toBeUndefined();
  expect(pages[0].layers.map((l: any) => l.kind)).toEqual([
    "image",
    "text",
    "vector",
  ]);
  const text = pages[0].layers[1];
  expect(text.text).toBe("PDF Light - export test");
  expect(text.font).toContain("Helvetica");
  expect(text.matrix).toEqual([1, 0, 0, 1, 30, 40]);
  expect(text.size).toBe(16);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: "test-results/import-ui-light.png",
    fullPage: true,
  });
});
test("page selection and image mode preserve rotated page dimensions", async ({
  page,
}) => {
  await boot(page);
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  const rotated = doc.addPage([400, 250]);
  rotated.node.set(PDFName.of("Rotate"), doc.context.obj(90));
  await upload(page, await doc.save());
  await page.locator("#import-page-1").uncheck();
  await page.locator("[name=import-mode][value=images]").check();
  await page.locator("#import-start").click();
  await expect(page.locator(".import-report")).toContainText(
    "Imported pages: 1",
  );
  const pages = await page.evaluate(() => (window as any).imported);
  expect(pages).toHaveLength(1);
  expect(pages[0].number).toBe(2);
  expect([pages[0].width, pages[0].height]).toEqual([250, 400]);
  expect(pages[0].layers).toHaveLength(1);
  expect(pages[0].layers[0].kind).toBe("image");
});
test("unsupported blend effects retain the whole page and are reported", async ({
  page,
}) => {
  await boot(page);
  const doc = await PDFDocument.create();
  const p = doc.addPage([200, 200]);
  p.drawRectangle({
    x: 20,
    y: 20,
    width: 100,
    height: 100,
    color: rgb(1, 0, 0),
    blendMode: "Multiply" as any,
  });
  await upload(page, await doc.save());
  await page.locator("#import-start").click();
  await expect(page.locator(".import-report")).toContainText(
    "Pages kept as images: 1",
  );
  const pages = await page.evaluate(() => (window as any).imported);
  expect(pages[0].layers.map((l: any) => l.kind)).toEqual(["image"]);
});
test("invalid files recover, cancelling a pending host import restores controls", async ({
  page,
}) => {
  const errors = await boot(page, false);
  await page.locator("#import-file").setInputFiles({
    name: "bad.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a pdf"),
  });
  await expect(page.getByRole("alert")).toContainText("Could not read");
  const doc = await PDFDocument.create();
  doc.addPage([100, 200]);
  await upload(page, await doc.save());
  await page.locator("#import-start").click();
  await expect(page.locator("#mode-export")).toBeDisabled();
  await page.locator("#import-cancel").click();
  await expect(page.locator("#import-start")).toBeEnabled();
  await expect(page.locator("#mode-export")).toBeEnabled();
  expect(errors).toEqual([]);
});

test("import translations remain usable in all nine languages", async ({
  page,
}) => {
  const { default: catalog } = await import("../../src/locales.json", {
    with: { type: "json" },
  });
  await boot(page);
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  await upload(page, await doc.save());
  for (const [id, l] of Object.entries(catalog.locales)) {
    await page.locator("#language").click();
    await page.locator(`[data-locale="${id}"]`).click();
    await expect(page.locator("#mode-import")).toHaveText(l.tabImport);
    await expect(page.locator("#import-start")).toHaveText(l.importStart);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
  }
  await page.locator("#language").click();
  await page.locator('[data-locale="ru"]').click();
  await page.locator("html").evaluate((e) => e.classList.add("figma-dark"));
  await page.screenshot({
    path: "test-results/import-ui-dark.png",
    fullPage: true,
  });
});
test("PDF import works in an opaque sandbox iframe without network or Web Crypto", async ({
  page,
}) => {
  const html = await readFile("dist/ui.html", "utf8");
  await page.route("https://pdf-light.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: route.request().url().endsWith("/ui")
        ? html
        : '<iframe sandbox="allow-scripts" src="https://pdf-light.test/ui" style="width:520px;height:650px"></iframe>',
    }),
  );
  await page.goto("https://pdf-light.test/host");
  const frame = page
    .frames()
    .find((f) => f.url() === "https://pdf-light.test/ui")!;
  await expect(frame.locator("#mode-import")).toBeVisible();
  await frame.locator("#mode-import").click();
  await frame.evaluate(() => {
    Object.defineProperty(window.crypto, "subtle", {
      value: undefined,
      configurable: true,
    });
    (window as any).requests = [];
    window.addEventListener("message", (e) =>
      (window as any).requests.push(e.data),
    );
  });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc
    .addPage([200, 300])
    .drawText("Offline", { x: 20, y: 200, font, size: 18 });
  await frame.locator("#import-file").setInputFiles({
    name: "offline.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await doc.save()),
  });
  await expect(frame.locator("#import-start")).toBeEnabled({ timeout: 30000 });
  await expect(frame.locator(".import-page img")).toHaveCount(1);
});
test("clipped text stays editable and character spacing is retained", async ({
  page,
}) => {
  await boot(page);
  const {
    pushGraphicsState,
    popGraphicsState,
    rectangle,
    clip,
    endPath,
    beginText,
    endText,
    setFontAndSize,
    setTextMatrix,
    setCharacterSpacing,
    showText,
  } = await import("pdf-lib");
  const doc = await PDFDocument.create(),
    p = doc.addPage([300, 200]),
    font = await doc.embedFont(StandardFonts.Helvetica);
  const key = p.node.newFontDictionary(font.name, font.ref);
  p.pushOperators(
    pushGraphicsState(),
    rectangle(10, 10, 250, 180),
    clip(),
    endPath(),
    beginText(),
    setFontAndSize(key, 18),
    setTextMatrix(1, 0, 0, 1, 20, 150),
    setCharacterSpacing(2),
    showText(font.encodeText("Spaced text")),
    endText(),
    popGraphicsState(),
  );
  await upload(page, await doc.save());
  await page.locator("#import-start").click();
  await expect(page.locator(".import-report")).toContainText(
    "Imported pages: 1",
  );
  const [imported] = await page.evaluate(() => (window as any).imported);
  expect(imported.fallback).toBeUndefined();
  const text = imported.layers.find((l: any) => l.kind === "text");
  expect(text.mask).toContain("clipPath");
  expect(text.spacing.every((s: any) => s.value === 2)).toBe(true);
  await writeFile("test-results/import-clipped.json", JSON.stringify(imported));
});

test("embedded subset fonts retain Cyrillic text as editable characters", async ({
  page,
}) => {
  await boot(page);
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(
    await readFile(
      "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
    ),
    { subset: true },
  );
  doc
    .addPage([400, 200])
    .drawText("Привет, дизайнер!", { x: 30, y: 100, size: 20, font });
  await upload(page, await doc.save());
  await page.locator("#import-start").click();
  await expect(page.locator(".import-report")).toContainText(
    "Imported pages: 1",
  );
  const [imported] = await page.evaluate(() => (window as any).imported);
  expect(imported.fallback).toBeUndefined();
  expect(imported.layers.find((l: any) => l.kind === "text").text).toBe(
    "Привет, дизайнер!",
  );
});

test("password-protected PDFs retry after a wrong password and unlock locally", async ({
  page,
}) => {
  const errors = await boot(page);
  await page
    .locator("#import-file")
    .setInputFiles("tests/fixtures/password.pdf");
  await expect(page.locator("#import-password")).toBeVisible();
  await page.locator("#import-password").fill("wrong");
  await page.locator("#import-password-form button").click();
  await expect(page.getByRole("alert")).toContainText("password");
  await page.locator("#import-password").fill("pdf-light");
  await page.locator("#import-password-form button").click();
  await expect(page.locator("#import-start")).toBeEnabled();
  await expect(page.locator("#import-password")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Import and Export share thanks and keyboard language controls", async ({
  page,
}) => {
  await boot(page);
  await expect(page.locator("#import-language")).toHaveCount(0);
  await expect(page.locator("#thanks")).toHaveCount(1);
  await expect(page.locator("#language")).toHaveCount(1);
  await page.locator("#thanks").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).hostMessages.filter((m: any) => m.type === "thanks")
            .length,
      ),
    )
    .toBe(1);
  await page.locator("#language").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.locator("#thanks")).toHaveText("Сказать спасибо");
  const importedFooter = await page.locator("#app-footer").innerHTML();
  await page.locator("#mode-export").click();
  await expect(page.locator("#language")).toContainText("RU");
  expect(await page.locator("#app-footer").innerHTML()).toBe(importedFooter);
  await page.locator("#mode-import").click();
  await page.locator("#language").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#language")).toBeFocused();
  await expect(page.locator(".language-menu")).toHaveCount(0);
});
