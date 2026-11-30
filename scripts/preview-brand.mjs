import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 1300 },
    deviceScaleFactor: 1,
  });
  const icons = await Promise.all(
    ["compress", "lightning", "fold"].map(
      async (n) =>
        "data:image/svg+xml;base64," +
        Buffer.from(await readFile(`docs/brand/icon-${n}.svg`)).toString(
          "base64",
        ),
    ),
  );
  const cards = ["Сжатие", "Лёгкость и скорость", "Складка"];
  await page.setContent(
    `<!doctype html><html lang="ru"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#e9e9e5;color:#202218;font-family:Inter,-apple-system,sans-serif;padding:40px}h1{font-size:32px;margin:0 0 7px;letter-spacing:-1px}p{margin:0;color:#62635a;font-size:14px}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:28px}.swatch{font-size:13px;display:flex;align-items:center;gap:10px}.swatch i{display:block;width:32px;height:32px;border-radius:8px;background:#ccff00;border:1px solid #cadb8a}.windows{display:flex;gap:24px}.window{width:448px;border-radius:14px;overflow:hidden;box-shadow:0 12px 26px #00000012;border:1px solid #d3d3ce;background:white}.native{height:44px;background:#f7f7f5;border-bottom:1px solid #ddd;display:flex;align-items:center;gap:9px;padding:0 16px;font-size:13px;font-weight:600}.native .dev{width:18px;height:18px;border-radius:3px;background:#333;color:white;font-size:10px;display:grid;place-items:center}.native .cross{margin-left:auto;font-size:23px;font-weight:300;color:#71716c}.dark{background:#222226;border-color:#42414a}.dark .native{background:#2b2b2b;border-color:#42414a;color:#f0eff4}.dark .native .dev{background:#eee;color:#333}.dark .native .cross{color:#eee}iframe{display:block;width:440px;border:0;margin:0 auto}.label{font-size:11px;letter-spacing:1px;margin-bottom:10px;color:#66685f}.caption{margin-top:24px;font-size:12px;max-width:800px;line-height:1.5}.concepts{display:flex;gap:24px;margin-top:24px}.concept{background:#f7f7f3;border:1px solid #d8d9cf;border-radius:16px;padding:20px;display:flex;align-items:center;gap:18px;flex:1}.concept img{width:96px;height:96px}.concept strong{display:block;font-size:15px;margin-bottom:7px}.concept small{font-size:12px;color:#6c6f60}.concept:first-child{border-color:#9ea982}h2{margin:34px 0 0;font-size:21px}.recommend{font-size:12px;color:#526600;margin-top:12px}</style><div class="top"><div><h1>PDF Light</h1><p>Одна шапка. Лаймовый акцент. Больше места для экспорта.</p></div><div class="swatch"><i></i>#CCFF00</div></div><div class="windows">${["light", "dark"].map((theme) => `<div><div class="label">${theme === "light" ? "СВЕТЛАЯ ТЕМА" : "ТЁМНАЯ ТЕМА"}</div><div class="window ${theme}"><div class="native"><span class="dev">&lt;/&gt;</span>PDF Light<span class="cross">×</span></div><iframe id="${theme}"></iframe></div></div>`).join("")}</div><p class="caption">Превью: единственная верхняя строка — оболочка Figma. Ниже — настоящий интерфейс новой локальной сборки.</p><h2>Какой знак подходит PDF Light?</h2><div class="concepts">${icons.map((src, i) => `<div class="concept"><img src="${src}" alt="${cards[i]}"><div><strong>${i + 1}. ${cards[i]}</strong><small>${["Лист + стрелки внутрь", "Лист + молния", "Широкое → компактное"][i]}</small></div></div>`).join("")}</div><p class="recommend">Мой выбор — № 1: он сразу говорит об уменьшении PDF.</p></html>`,
  );
  const html = await readFile("dist/ui.html", "utf8");
  const frames = [
    { id: "1", name: "01 — Cover", width: 794, height: 1123 },
    { id: "2", name: "02 — Key findings", width: 794, height: 1123 },
    { id: "3", name: "03 — Recommendations", width: 794, height: 1123 },
  ];
  for (const theme of ["light", "dark"]) {
    const frame = await page.locator("#" + theme).contentFrame();
    await frame.locator("body").waitFor();
    const handle = await page.locator("#" + theme).elementHandle();
    const context = await handle.contentFrame();
    await context.setContent(html);
    await context.evaluate(
      ({ theme, frames }) => {
        if (theme === "dark")
          document.documentElement.classList.add("figma-dark");
        window.postMessage(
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
      },
      { theme, frames },
    );
    await context.waitForSelector(".frame");
    const height = await context.evaluate(
      () => document.querySelector("#app").getBoundingClientRect().height,
    );
    await page
      .locator("#" + theme)
      .evaluate((el, height) => (el.style.height = height + "px"), height);
    const check = await context.evaluate(() => ({
      headers: document.querySelectorAll("header,#close").length,
      accent: getComputedStyle(document.documentElement)
        .getPropertyValue("--accent")
        .trim(),
      images: [...document.images].every(
        (i) => i.complete && i.naturalWidth > 0,
      ),
    }));
    console.log(theme, check);
  }
  await page.screenshot({
    path: "docs/brand/lime-preview.png",
    fullPage: true,
  });
  for (let i = 0; i < icons.length; i++) {
    const p = await browser.newPage({
      viewport: { width: 128, height: 128 },
      deviceScaleFactor: 4,
    });
    await p.setContent(
      `<style>body{margin:0}</style><img width="128" height="128" src="${icons[i]}">`,
    );
    await p
      .locator("img")
      .screenshot({
        path: `docs/brand/icon-${["compress", "lightning", "fold"][i]}-512.png`,
      });
    await p.close();
  }
} finally {
  await browser.close();
}
