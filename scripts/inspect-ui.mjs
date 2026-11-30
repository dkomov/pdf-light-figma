import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 440, height: 950 } });
await p.setContent(await readFile("dist/ui.html", "utf8"));
await p.evaluate(() =>
  window.postMessage(
    {
      pluginMessage: {
        type: "selection",
        revision: 1,
        frames: [{ id: "1", name: "Cover", width: 794, height: 1123 }],
      },
    },
    "*",
  ),
);
for (const locale of [
  "en",
  "ru",
  "de",
  "fr",
  "es",
  "it",
  "zh-Hans",
  "ja",
  "ko",
]) {
  await p.evaluate(
    (locale) =>
      window.postMessage({ pluginMessage: { type: "locale", locale } }, "*"),
    locale,
  );
  await p.waitForFunction(
    (locale) => document.documentElement.lang === locale,
    locale,
  );
  console.log(
    locale,
    await p.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter((e) => e.getBoundingClientRect().right > 441)
        .map((e) => [
          e.tagName,
          e.className,
          e.getBoundingClientRect().width,
          e.textContent?.slice(0, 30),
        ])
        .slice(-15),
    ),
  );
}
await p.screenshot({ path: "test-results/inspect.png", fullPage: true });
await b.close();
