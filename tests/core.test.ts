import { test } from "node:test";
import assert from "node:assert/strict";
import {
  operations,
  roundPaths,
  multiply,
  identity,
  targetSize,
} from "../src/content";
import { filename, uniqueNames } from "../src/files";
import { combinePdfs, optimizePdf } from "../src/pdf";
import { PDFDocument, PDFName, PDFArray, PDFDict } from "pdf-lib";
import { fixture, imageSizes } from "./fixtures";
import catalog from "../src/locales.json";
test("rounds paths without changing strings, comments, text matrices or colors", () => {
  const input =
    "% 1.234 m\n1.23456 2.98765 m\n(3.14159 \\( 1.234 m) Tj\n[<1234> -23.456 (8.888)] TJ\n1.234 0 0 1 12.3456 0 Tm\n0.1234 0.5678 0.9999 rg";
  const out = roundPaths(input, 2);
  assert.equal(out, input.replace("1.23456 2.98765 m", "1.23 2.99 m"));
});
test("original is byte-for-byte unchanged; strong rounds to one decimal", () => {
  assert.equal(roundPaths("0.123456 0.876543 m", null), "0.123456 0.876543 m");
  assert.equal(roundPaths("0.123456 0.876543 m", 1), "0.1 0.9 m");
});
test("inline images and malformed strings are left intact", () => {
  for (const s of [
    "q BI /W 1 ID 1.234 5.678 m EI Q",
    "(unclosed 1.234 5.678 m",
  ]) {
    assert.equal(operations(s), null);
    assert.equal(roundPaths(s, 1), s);
  }
});
test("negative zero, short integers and exponent-like operators remain valid", () => {
  assert.equal(roundPaths("-0.001 200 m", 1), "0 200 m");
  assert.equal(roundPaths("1e4 20 m", 1), "1e4 20 m");
});
test("matrix multiplication and PPI preserve rotations and never upscale", () => {
  assert.deepEqual(
    multiply(identity, [0, 100, -200, 0, 3, 4]),
    [0, 100, -200, 0, 3, 4],
  );
  assert.deepEqual(targetSize(900, 600, 180, 120, 144), {
    width: 360,
    height: 240,
  });
  assert.deepEqual(targetSize(100, 100, 300, 300, 288), {
    width: 100,
    height: 100,
  });
});
test("safe distinct PDF names, including case collisions and paths", () => {
  assert.equal(filename("../a/b.pdf"), "..-a-b.pdf");
  assert.deepEqual(uniqueNames(["Report", "report", "Report (2)"]), [
    "Report.pdf",
    "report (2).pdf",
    "Report (2) (2).pdf",
  ]);
});
test("all locales have the English keys and matching placeholders", () => {
  const keys = Object.keys(catalog.locales.en).sort();
  for (const l of Object.values(catalog.locales)) {
    assert.deepEqual(Object.keys(l).sort(), keys);
    for (const key of keys) {
      const k = key as keyof typeof l;
      assert.deepEqual(
        (l[k].match(/\{\w+\}/g) || []).sort(),
        (catalog.locales.en[k].match(/\{\w+\}/g) || []).sort(),
      );
    }
  }
});
test("merged PDFs keep page dimensions and order", async () => {
  const a = await PDFDocument.create();
  a.addPage([111, 222]);
  const b = await PDFDocument.create();
  b.addPage([333, 444]);
  const merged = await PDFDocument.load(
    await combinePdfs([await a.save(), await b.save()]),
  );
  assert.deepEqual(
    merged.getPages().map((p) => [p.getWidth(), p.getHeight()]),
    [
      [111, 222],
      [333, 444],
    ],
  );
});
test("raster resolution uses the largest occurrence and retains links", async () => {
  const input = await fixture({ twice: true });
  let target = [0, 0];
  const out = await optimizePdf(
    input,
    { ppi: 72, digits: 2, merge: true },
    async (i) => {
      target = [i.targetWidth, i.targetHeight];
      return {
        encoding: "rgb",
        data: new Uint8Array(i.targetWidth * i.targetHeight * 3).fill(100),
      };
    },
  );
  assert.deepEqual(target, [360, 240]);
  assert.ok(out.bytes.length < input.length);
  assert.equal(out.resized, 1);
  assert.ok((await imageSizes(out.bytes)).some((i) => i.width === 360));
  const doc = await PDFDocument.load(out.bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray);
  const a = annots.lookup(0, PDFDict).lookup(PDFName.of("A"), PDFDict);
  assert.equal(
    a.lookup(PDFName.of("URI"))?.toString(),
    "(https://example.org)",
  );
});
test("transparent images are resized together with their masks", async () => {
  const input = await fixture({ alpha: true });
  const out = await optimizePdf(
    input,
    { ppi: 72, digits: null, merge: true },
    async (i) => {
      assert.equal(i.alpha?.length, 900 * 600);
      return {
        encoding: "rgb",
        data: new Uint8Array(i.targetWidth * i.targetHeight * 3),
        alpha: new Uint8Array(i.targetWidth * i.targetHeight).fill(128),
      };
    },
  );
  const sizes = await imageSizes(out.bytes);
  assert.ok(sizes.some((i) => i.mask && i.width === 180 && i.height === 120));
});
test("unsupported colors are preserved with an explicit warning", async () => {
  const input = await fixture({ unsupported: true });
  const out = await optimizePdf(
    input,
    { ppi: 72, digits: null, merge: true },
    async () => {
      throw new Error("must not decode CMYK");
    },
  );
  assert.equal(out.resized, 0);
  assert.equal(out.skipped, 1);
  assert.ok((await imageSizes(out.bytes)).some((i) => i.width === 900));
});
test("abort stops optimization without returning an incomplete PDF", async () => {
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    optimizePdf(
      await fixture(),
      { ppi: 72, digits: 2, merge: true },
      async () => {
        throw new Error("unreachable");
      },
      c.signal,
    ),
  );
});
test("large transforms cannot amplify the requested rounding error", () => {
  assert.equal(
    roundPaths("1000 0 0 1000 0 0 cm 0.1234567 0.9876543 m", 2),
    "1000 0 0 1000 0 0 cm 0.12346 0.98765 m",
  );
  assert.equal(
    roundPaths("0.1234567 0.9876543 m", 2, 1000),
    "0.12346 0.98765 m",
  );
});
