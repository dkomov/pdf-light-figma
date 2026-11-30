import {
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  drawObject,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  rgb,
  PDFRawStream,
} from "pdf-lib";
export async function fixture({
  width = 900,
  height = 600,
  alpha = false,
  twice = false,
  unsupported = false,
  jpeg = undefined as Uint8Array | undefined,
} = {}) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([360, 300]);
  const data = new Uint8Array(width * height * 3);
  let seed = 923;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (i % 3 === 0 ? 100 : i % 3 === 1 ? 80 : 170) + (seed >>> 28);
  }
  const dict: Record<string, any> = {
    Type: "XObject",
    Subtype: "Image",
    Width: width,
    Height: height,
    BitsPerComponent: 8,
    ColorSpace: unsupported ? "DeviceCMYK" : "DeviceRGB",
  };
  if (alpha) {
    const mask = Uint8Array.from({ length: width * height }, (_, i) =>
      Math.round((255 * (i % width)) / width),
    );
    dict.SMask = doc.context.register(
      doc.context.flateStream(mask, {
        Type: "XObject",
        Subtype: "Image",
        Width: width,
        Height: height,
        BitsPerComponent: 8,
        ColorSpace: "DeviceGray",
      }),
    );
  }
  const image = doc.context.register(
    jpeg
      ? doc.context.stream(jpeg, { ...dict, Filter: ["DCTDecode"] })
      : doc.context.flateStream(data, dict),
  );
  const key = page.node.newXObject("Photo", image);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(180, 0, 0, 120, 30, 70),
    drawObject(key),
    popGraphicsState(),
  );
  if (twice)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(360, 0, 0, 240, 0, 0),
      drawObject(key),
      popGraphicsState(),
    );
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("PDF Light — export test".replace("—", "-"), {
    x: 30,
    y: 260,
    size: 16,
    font,
  });
  page.drawRectangle({
    x: 20.123456789,
    y: 15.987654321,
    width: 300.123456789,
    height: 20.987654321,
    color: rgb(0.3, 0.2, 0.8),
  });
  const annot = doc.context.register(
    doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [30, 250, 250, 280],
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of("https://example.org") },
    }),
  );
  page.node.set(PDFName.of("Annots"), doc.context.obj([annot]));
  return doc.save({ useObjectStreams: false });
}
export async function imageSizes(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects().flatMap(([, o]) =>
    o instanceof PDFRawStream &&
    o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image"
      ? [
          {
            width: Number(o.dict.get(PDFName.of("Width"))?.toString()),
            height: Number(o.dict.get(PDFName.of("Height"))?.toString()),
            mask:
              o.dict.get(PDFName.of("ColorSpace"))?.toString() ===
              "/DeviceGray",
          },
        ]
      : [],
  );
}
