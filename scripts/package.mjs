import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const entries = {};
for (const file of [
  "manifest.json",
  "assets/icon.svg",
  "assets/icon-128.png",
  "assets/icon-512.png",
  "dist/code.js",
  "dist/ui.html",
  "LICENSE",
  "README.md",
  "CHANGELOG.md",
  "THIRD_PARTY_NOTICES.md",
  "licenses/Apache-2.0.txt",
  "licenses/README.md",
])
  entries[file] = new Uint8Array(await readFile(file));
for (const file of [
  "ARCHITECTURE.md",
  "PRIVACY.md",
  "TESTING.md",
  "HISTORY.md",
  "ui-light.png",
  "ui-dark.png",
  "import-light.png",
  "import-dark.png",
])
  entries["docs/" + file] = new Uint8Array(await readFile("docs/" + file));
for (const pkg of [
  "pdfjs-dist",
  "@noble/hashes",
  "pdf-lib",
  "@pdf-lib/standard-fonts",
  "@pdf-lib/upng",
  "pako",
  "tslib",
  "fflate",
]) {
  const dir = "node_modules/" + pkg;
  for (const file of await readdir(dir))
    if (/^(licen[cs]e|notice|copyright)/i.test(file))
      entries["licenses/" + pkg.replace("/", "-") + "/" + file] =
        new Uint8Array(await readFile(dir + "/" + file));
}
for (const folder of ["cmaps", "standard_fonts", "wasm"])
  for (const file of await readdir("node_modules/pdfjs-dist/" + folder))
    if (/^(licen[cs]e|notice|copyright)/i.test(file))
      entries["licenses/pdfjs-dist/" + folder + "/" + file] = new Uint8Array(
        await readFile("node_modules/pdfjs-dist/" + folder + "/" + file),
      );
entries["INSTALL.txt"] = strToU8(
  "Extract this archive. In Figma desktop choose Plugins > Development > Import plugin from manifest, then select manifest.json. The manifest includes the assigned PDF Light ID. For a separately published fork, use your own Figma-assigned ID. This is a developer preview; native acceptance testing is pending. See README.md.\n",
);
await mkdir("dist", { recursive: true });
const path = `dist/pdf-light-figma-${version}.zip`;
await writeFile(path, zipSync(entries, { level: 9 }));
console.log(path);
