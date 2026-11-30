import type { Rasterize } from "./pdf";
export const rasterize: Rasterize = async (input) => {
  const source = document.createElement("canvas");
  source.width = input.width;
  source.height = input.height;
  const ctx = source.getContext("2d", { willReadFrequently: true })!;
  if (input.encoding === "jpeg") {
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(input.data)], { type: "image/jpeg" }),
    );
    try {
      ctx.drawImage(bitmap, 0, 0, input.width, input.height);
    } finally {
      bitmap.close();
    }
  } else {
    const pixels = ctx.createImageData(input.width, input.height);
    for (let i = 0; i < input.width * input.height; i++) {
      const j = i * 4,
        k = i * (input.encoding === "rgb" ? 3 : 1);
      pixels.data[j] = input.data[k];
      pixels.data[j + 1] = input.data[k + (input.encoding === "rgb" ? 1 : 0)];
      pixels.data[j + 2] = input.data[k + (input.encoding === "rgb" ? 2 : 0)];
      pixels.data[j + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  if (input.alpha) {
    const pixels = ctx.getImageData(0, 0, input.width, input.height);
    for (let i = 0; i < input.alpha.length; i++)
      pixels.data[i * 4 + 3] = input.alpha[i];
    ctx.putImageData(pixels, 0, 0);
  }
  const out = document.createElement("canvas");
  out.width = input.targetWidth;
  out.height = input.targetHeight;
  const target = out.getContext("2d", { willReadFrequently: true })!;
  target.imageSmoothingEnabled = true;
  target.imageSmoothingQuality = "high";
  target.drawImage(source, 0, 0, out.width, out.height);
  source.width = source.height = 1;
  if (input.alpha) {
    const pixels = target.getImageData(0, 0, out.width, out.height).data;
    const rgb = new Uint8Array(out.width * out.height * 3),
      alpha = new Uint8Array(out.width * out.height);
    for (let i = 0; i < alpha.length; i++) {
      rgb.set(pixels.subarray(i * 4, i * 4 + 3), i * 3);
      alpha[i] = pixels[i * 4 + 3];
    }
    out.width = out.height = 1;
    return { data: rgb, alpha, encoding: "rgb" };
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Image encoding failed"))),
      "image/jpeg",
      0.88,
    ),
  );
  out.width = out.height = 1;
  return { data: new Uint8Array(await blob.arrayBuffer()), encoding: "jpeg" };
};
