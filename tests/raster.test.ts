import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFRawStream, PDFOperator } from "pdf-lib";
import { fixture, imageSizes } from "./fixtures";
import { optimizePdf, type Rasterize } from "../src/pdf";

const settings = { ppi: 72 as const, digits: null, merge: true };
const resize: Rasterize = async (i) => ({
  encoding: "rgb",
  data: new Uint8Array(i.targetWidth * i.targetHeight * 3).fill(100),
});
async function document() {
  const doc = await PDFDocument.load(await fixture());
  const page = doc.getPage(0);
  const image = doc.context
    .enumerateIndirectObjects()
    .find(
      ([, o]) =>
        o instanceof PDFRawStream &&
        o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image",
    )!;
  return { doc, page, image: image[1] as PDFRawStream, imageRef: image[0] };
}

test("single-element filter arrays work at every raster resolution", async () => {
  const { doc, image } = await document();
  image.dict.set(PDFName.of("Filter"), doc.context.obj(["FlateDecode"]));
  const input = await doc.save();
  for (const ppi of [288, 144, 72] as const) {
    const out = await optimizePdf(input, { ...settings, ppi }, resize);
    assert.equal(out.resized, 1);
    assert.equal(out.skipped, 0);
    assert.equal((await imageSizes(out.bytes))[0].width, ppi * 2.5);
  }
});

test("vector-only shading and soft masks do not disable unrelated images", async () => {
  const { doc, page } = await document();
  page.node.Resources()!.set(
    PDFName.of("Pattern"),
    doc.context.obj({
      P1: {
        Type: "Pattern",
        PatternType: 2,
        Shading: {
          ShadingType: 2,
          ColorSpace: "DeviceRGB",
          Coords: [0, 0, 100, 0],
          Function: {
            FunctionType: 2,
            Domain: [0, 1],
            C0: [0, 0, 0],
            C1: [1, 1, 1],
            N: 1,
          },
        },
      },
    }),
  );
  const mask = doc.context.register(
    doc.context.flateStream("0.5 g 0 0 100 100 re f", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 360, 300],
      Resources: {},
      Group: { S: "Transparency", CS: "DeviceGray" },
    }),
  );
  const state = page.node.newExtGState(
    "Mask",
    doc.context.obj({ SMask: { S: "Luminosity", G: mask } }),
  );
  page.pushOperators(
    PDFOperator.of("q" as any),
    PDFOperator.of("cs" as any, [PDFName.of("Pattern")]),
    PDFOperator.of("scn" as any, [PDFName.of("P1")]),
    PDFOperator.of("gs" as any, [state]),
    PDFOperator.of("Q" as any),
  );
  const out = await optimizePdf(await doc.save(), settings, resize);
  assert.equal(out.resized, 1);
  assert.equal(out.skipped, 0);
});

for (const appearance of [
  "soft mask",
  "tiling pattern",
  "annotation",
] as const) {
  test(`an image shared with a ${appearance} is preserved`, async () => {
    const { doc, page, imageRef } = await document();
    const form = doc.context.register(
      doc.context.flateStream("q 1000 0 0 1000 0 0 cm /Im Do Q", {
        Type: appearance === "tiling pattern" ? "Pattern" : "XObject",
        ...(appearance === "tiling pattern"
          ? {
              PatternType: 1,
              PaintType: 1,
              TilingType: 1,
              XStep: 1000,
              YStep: 1000,
            }
          : { Subtype: "Form" }),
        BBox: [0, 0, 1000, 1000],
        Resources: { XObject: { Im: imageRef } },
      }),
    );
    if (appearance === "soft mask") {
      const state = page.node.newExtGState(
        "Mask",
        doc.context.obj({ SMask: { S: "Alpha", G: form } }),
      );
      page.pushOperators(PDFOperator.of("gs" as any, [state]));
    } else if (appearance === "tiling pattern") {
      page.node
        .Resources()!
        .set(PDFName.of("Pattern"), doc.context.obj({ Tile: form }));
      page.pushOperators(
        PDFOperator.of("cs" as any, [PDFName.of("Pattern")]),
        PDFOperator.of("scn" as any, [PDFName.of("Tile")]),
      );
    } else {
      page.node.set(
        PDFName.of("Annots"),
        doc.context.obj([
          doc.context.register(
            doc.context.obj({
              Type: "Annot",
              Subtype: "Stamp",
              Rect: [0, 0, 100, 100],
              AP: { N: form },
            }),
          ),
        ]),
      );
    }
    let called = false;
    const out = await optimizePdf(await doc.save(), settings, async (i) => {
      called = true;
      return resize(i);
    });
    assert.equal(called, false);
    assert.equal(out.resized, 0);
    assert.equal(out.skipped, 1);
    assert.ok((await imageSizes(out.bytes)).some((i) => i.width === 900));
  });
}

test("unrecognized RGB ICC profiles are not treated as sRGB by name", async () => {
  const { doc, image } = await document();
  const profile = doc.context.register(
    doc.context.flateStream("sRGB IEC61966-2.1", {
      N: 3,
      Alternate: "DeviceRGB",
    }),
  );
  image.dict.set(
    PDFName.of("ColorSpace"),
    doc.context.obj(["ICCBased", profile]),
  );
  let called = false;
  const out = await optimizePdf(await doc.save(), settings, async (i) => {
    called = true;
    return resize(i);
  });
  assert.equal(called, false);
  assert.equal(out.resized, 0);
  assert.equal(out.skipped, 1);
});
