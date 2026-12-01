import { chromium } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
const directory = "docs/community";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  const html = await readFile("dist/ui.html", "utf8");
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      viewport: { width: 440, height: 1000 },
      deviceScaleFactor: 2,
    });
    await page.setContent(html);
    await page.evaluate(
      ({ theme }) => {
        if (theme === "dark")
          document.documentElement.classList.add("figma-dark");
        window.postMessage(
          {
            pluginMessage: {
              type: "selection",
              channel: "__PDF_LIGHT_CHANNEL__",
              revision: 1,
              pageName: "Annual report",
              frames: [
                { id: "1", name: "Cover", width: 794, height: 1123 },
                { id: "2", name: "Key findings", width: 794, height: 1123 },
                { id: "3", name: "Recommendations", width: 794, height: 1123 },
              ],
            },
          },
          "*",
        );
      },
      { theme },
    );
    await page.locator(".frame").first().waitFor();
    await page
      .locator("#app")
      .screenshot({ path: `${directory}/ui-${theme}.png` });
    await page.close();
  }
  const iconSvg =
    "data:image/svg+xml;base64," +
    (await readFile("assets/icon.svg")).toString("base64");
  for (const size of [128, 512]) {
    const iconPage = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await iconPage.setContent(
      `<style>body{margin:0;background:transparent}img{display:block}</style><img width="${size}" height="${size}" src="${iconSvg}">`,
    );
    await iconPage.locator("img").screenshot({
      path: `${directory}/icon-${size}.png`,
      omitBackground: true,
    });
    await iconPage.close();
  }
  const icon =
    "data:image/png;base64," +
    (await readFile(`${directory}/icon-512.png`)).toString("base64");
  const preview =
    "data:image/png;base64," +
    (await readFile(`${directory}/ui-dark.png`)).toString("base64");
  const cover = `<!doctype html><html lang="en"><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#17181b;color:#f6f6f2;font-family:Inter,-apple-system,BlinkMacSystemFont,Arial,sans-serif}.brand{position:absolute;left:112px;top:95px;display:flex;align-items:center;gap:24px;font-size:42px;font-weight:600;letter-spacing:-1.5px}.brand img{width:80px;height:80px}.tag{position:absolute;left:112px;top:258px;color:#adadb6;font-size:25px;letter-spacing:4px;text-transform:uppercase}.headline{position:absolute;left:105px;top:317px;margin:0;font-size:112px;line-height:1.08;letter-spacing:-5px;font-weight:650}.headline span{display:block;color:#ccff00}.description{position:absolute;left:112px;top:623px;font-size:32px;line-height:1.4;color:#c6c6ce;width:890px;letter-spacing:-.6px;margin:0}.features{position:absolute;left:112px;bottom:173px;display:flex;gap:14px}.features span{border:1px solid #414247;border-radius:100px;padding:17px 23px;font-size:22px;color:#e4e4e9}.footer{position:absolute;left:112px;bottom:94px;display:flex;align-items:center;gap:13px;font-size:23px;color:#a6a7ae}.dot{width:10px;height:10px;border-radius:50%;background:#ccff00}.window{position:absolute;left:1310px;top:62px;width:480px;border-radius:24px;overflow:hidden;border:1px solid #45464b;box-shadow:0 38px 100px #0009;background:#222226}.bar{height:53px;background:#2b2b2e;display:flex;align-items:center;gap:10px;padding:0 21px;border-bottom:1px solid #44444c;font-size:17px;font-weight:600}.bar img{width:22px;height:22px;border-radius:5px}.bar .close{margin-left:auto;color:#b1b1bd;font-size:27px;font-weight:300}.screen{width:100%;display:block}.accent{position:absolute;left:1204px;top:95px;width:5px;height:890px;background:#ccff00;border-radius:4px}
  </style><div class="brand"><img src="${icon}">PDF Light</div><div class="tag">PDF export for Figma</div><h1 class="headline">Smaller PDFs.<span>More control.</span></h1><p class="description">Export your selected frames.<br>Fine-tune images and vector precision.</p><div class="features"><span>288 / 144 / 72 ppi</span><span>Merge & reorder</span><span>9 languages</span></div><div class="footer"><i class="dot"></i>Free & open source<span style="margin:0 8px;color:#56575e">/</span>Processed on your device</div><div class="accent"></div><div class="window"><div class="bar"><img src="${icon}">PDF Light<span class="close">×</span></div><img class="screen" src="${preview}"></div></html>`;
  await writeFile(`${directory}/thumbnail.html`, cover);
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  await page.setContent(cover);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${directory}/thumbnail.png` });
  console.log("Community icon, cover and interface previews generated.");
} finally {
  await browser.close();
}
