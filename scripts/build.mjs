import { build } from "esbuild";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["src/code.ts"],
  outfile: "dist/code.js",
  bundle: true,
  target: "es2017",
  format: "iife",
  legalComments: "eof",
});
const pdfAssets = {};
for (const folder of ["cmaps", "standard_fonts", "wasm"])
  for (const file of await readdir(`node_modules/pdfjs-dist/${folder}`))
    if (/\.(bcmap|pfb|ttf|wasm)$/.test(file))
      pdfAssets[folder + "/" + file] = (
        await readFile(`node_modules/pdfjs-dist/${folder}/${file}`)
      ).toString("base64");
const ui = await build({
  entryPoints: ["src/ui.ts"],
  bundle: true,
  write: false,
  target: "es2020",
  format: "iife",
  loader: { ".svg": "dataurl" },
  plugins: [
    {
      name: "pdf-assets",
      setup(b) {
        b.onResolve({ filter: /^pdf-light:pdfjs-assets$/ }, () => ({
          path: "assets",
          namespace: "pdf-assets",
        }));
        b.onLoad({ filter: /.*/, namespace: "pdf-assets" }, () => ({
          contents: "export default " + JSON.stringify(pdfAssets),
          loader: "js",
        }));
      },
    },
  ],
  legalComments: "eof",
});
const css = await readFile("src/ui.css", "utf8");
await writeFile(
  "dist/ui.html",
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><main id="app"></main><script>${ui.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
);
console.log("Built dist/code.js and self-contained dist/ui.html");
