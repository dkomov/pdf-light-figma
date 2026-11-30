// Local, optional PDF-engine smoke check. Never uploads the supplied document.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error("Usage: node scripts/check-pdf.mjs input.pdf output.pdf");
const built = await build({
  stdin: {
    contents:
      "import {optimizePdf} from './src/pdf';import {rasterize} from './src/raster';window.checkPdf=(bytes)=>optimizePdf(bytes,{ppi:144,digits:2,merge:true},rasterize);",
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
});
const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: built.outputFiles[0].text });
  const result = await page.evaluate(
    async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const result = await window.checkPdf(bytes);
      let s = "";
      for (let i = 0; i < result.bytes.length; i += 8192)
        s += String.fromCharCode(...result.bytes.subarray(i, i + 8192));
      return {
        data: btoa(s),
        before: bytes.length,
        after: result.bytes.length,
        resized: result.resized,
        skipped: result.skipped,
      };
    },
    (await readFile(input)).toString("base64"),
  );
  await writeFile(output, Buffer.from(result.data, "base64"));
  delete result.data;
  console.log(result);
} finally {
  await browser.close();
}
