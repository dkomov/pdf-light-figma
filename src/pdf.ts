import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFArray,
  PDFDict,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from "pdf-lib";
import {
  identity,
  multiply,
  operations,
  roundPaths,
  targetSize,
  type Matrix,
} from "./content";
export type Settings = {
  ppi: 72 | 144 | 288;
  digits: 1 | 2 | null;
  merge: boolean;
};
export type RasterInput = {
  width: number;
  height: number;
  data: Uint8Array;
  encoding: "rgb" | "gray" | "jpeg";
  alpha?: Uint8Array;
  targetWidth: number;
  targetHeight: number;
};
export type RasterOutput = {
  data: Uint8Array;
  encoding: "jpeg" | "rgb";
  alpha?: Uint8Array;
};
export type Rasterize = (input: RasterInput) => Promise<RasterOutput>;
const name = (n: string) => PDFName.of(n);
// PDF content operators are ASCII. Preserve every other byte exactly (TextDecoder latin1 maps 0x80-9f).
const binary = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192)
    s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function numeric(d: PDFDict, k: string, fallback = 0) {
  const n = d.lookup(name(k));
  return n instanceof PDFNumber ? n.asNumber() : fallback;
}
function label(d: PDFDict, k: string) {
  const v = d.lookup(name(k));
  return v instanceof PDFName ? v.decodeText() : "";
}
function decoded(s: PDFRawStream) {
  return decodePDFRawStream(s).decode();
}
function matrix(d: PDFDict): Matrix {
  const a = d.lookup(name("Matrix"));
  return a instanceof PDFArray && a.size() === 6
    ? (a.asArray().map((v) => Number(v.toString())) as Matrix)
    : identity;
}
export async function optimizePdf(
  input: Uint8Array,
  settings: Settings,
  rasterize: Rasterize,
  signal?: AbortSignal,
) {
  const doc = await PDFDocument.load(input, { updateMetadata: false });
  const uses = new Map<PDFRawStream, { w: number; h: number }>();
  const streams = new Set<PDFRawStream>();
  const formScales = new Map<PDFRawStream, number>();
  let safe = true,
    skipped = 0,
    resized = 0;
  function walk(
    source: string,
    res: PDFDict | undefined,
    initial: Matrix,
    ancestors: Set<PDFRawStream>,
  ) {
    const ops = operations(source);
    if (!ops) {
      safe = false;
      return;
    }
    let ctm = initial;
    const stack: Matrix[] = [];
    for (const { op, args } of ops) {
      if (op === "q") stack.push([...ctm]);
      else if (op === "Q") {
        if (!stack.length) {
          safe = false;
          return;
        }
        ctm = stack.pop()!;
      } else if (op === "cm") {
        if (args.length !== 6 || !args.every((a) => a.kind === "number")) {
          safe = false;
          return;
        }
        ctm = multiply(ctm, args.map((a) => Number(a.raw)) as Matrix);
      } else if (op === "Do") {
        const xo = res?.lookup(name("XObject"));
        if (!(xo instanceof PDFDict) || args.length !== 1) {
          safe = false;
          continue;
        }
        const key = PDFName.of(
          args[0].raw
            .slice(1)
            .replace(/#([0-9a-f]{2})/gi, (_, h) =>
              String.fromCharCode(parseInt(h, 16)),
            ),
        );
        const s = xo.lookup(key);
        if (!(s instanceof PDFRawStream)) {
          safe = false;
          continue;
        }
        if (label(s.dict, "Subtype") === "Image") {
          const old = uses.get(s) || { w: 0, h: 0 };
          uses.set(s, {
            w: Math.max(old.w, Math.hypot(ctm[0], ctm[1])),
            h: Math.max(old.h, Math.hypot(ctm[2], ctm[3])),
          });
        } else if (label(s.dict, "Subtype") === "Form") {
          if (ancestors.has(s) || ancestors.size > 32) {
            safe = false;
            continue;
          }
          streams.add(s);
          const parent = multiply(ctm, matrix(s.dict));
          formScales.set(
            s,
            Math.max(
              formScales.get(s) || 1,
              Math.hypot(parent[0], parent[1]),
              Math.hypot(parent[2], parent[3]),
            ),
          );
          const next = new Set(ancestors);
          next.add(s);
          const r = s.dict.lookup(name("Resources"));
          try {
            walk(
              binary(decoded(s)),
              r instanceof PDFDict ? r : res,
              multiply(ctm, matrix(s.dict)),
              next,
            );
          } catch {
            safe = false;
          }
        }
      }
      // Pattern/soft-mask appearances may reuse images at other scales: keep raster bytes in these documents.
      else if (op === "gs" || op === "scn" || op === "SCN") {
        if (op === "gs") {
          const gs = res?.lookup(name("ExtGState"));
          const state =
            gs instanceof PDFDict && args[0]
              ? gs.lookup(name(args[0].raw.slice(1)))
              : undefined;
          if (
            state instanceof PDFDict &&
            state.has(name("SMask")) &&
            label(state, "SMask") !== "None"
          )
            safe = false;
        } else if (args.some((a) => a.kind === "name")) safe = false;
      }
    }
    if (stack.length) safe = false;
  }
  for (const page of doc.getPages()) {
    // Appearance streams are outside the page-content traversal; retain image data when present.
    const annots = page.node.lookup(name("Annots"));
    if (annots instanceof PDFArray)
      for (const a of annots.asArray()) {
        const ad = doc.context.lookup(a);
        if (ad instanceof PDFDict && ad.has(name("AP"))) safe = false;
      }
    const contents = page.node.Contents();
    const parts =
      contents instanceof PDFArray
        ? contents.asArray().map((v) => doc.context.lookup(v))
        : [contents];
    const raw = parts.filter(
      (p): p is PDFRawStream => p instanceof PDFRawStream,
    );
    raw.forEach((p) => streams.add(p));
    try {
      const unit = numeric(page.node, "UserUnit", 1);
      walk(
        raw.map((s) => binary(decoded(s))).join("\n"),
        page.node.Resources(),
        [unit, 0, 0, unit, 0, 0],
        new Set(),
      );
    } catch {
      safe = false;
    }
  }
  const refs = new Map<PDFRawStream, PDFRef>();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects())
    if (obj instanceof PDFRawStream) refs.set(obj, ref);
  if (safe)
    for (const [s, use] of uses) {
      signal?.throwIfAborted();
      const w = numeric(s.dict, "Width"),
        h = numeric(s.dict, "Height");
      const target = targetSize(w, h, use.w, use.h, settings.ppi);
      if (!w || !h || (target.width >= w && target.height >= h)) continue;
      if (
        w * h > 32_000_000 ||
        !refs.has(s) ||
        numeric(s.dict, "BitsPerComponent") !== 8 ||
        s.dict.has(name("Decode")) ||
        s.dict.has(name("Mask")) ||
        s.dict.has(name("SMaskInData"))
      ) {
        skipped++;
        continue;
      }
      const cs = label(s.dict, "ColorSpace");
      const filter = label(s.dict, "Filter");
      if (cs !== "DeviceRGB" && cs !== "DeviceGray") {
        skipped++;
        continue;
      }
      const mask = s.dict.lookup(name("SMask"));
      let alpha: Uint8Array | undefined;
      try {
        if (mask) {
          if (
            !(mask instanceof PDFRawStream) ||
            numeric(mask.dict, "Width") !== w ||
            numeric(mask.dict, "Height") !== h ||
            numeric(mask.dict, "BitsPerComponent") !== 8 ||
            label(mask.dict, "ColorSpace") !== "DeviceGray" ||
            mask.dict.has(name("Decode")) ||
            mask.dict.has(name("Matte"))
          ) {
            skipped++;
            continue;
          }
          alpha = decoded(mask);
          if (alpha.length !== w * h) {
            skipped++;
            continue;
          }
        }
        // Predictors are intentionally retained, not decoded incorrectly by pdf-lib's basic Flate decoder.
        if (
          s.dict.has(name("DecodeParms")) ||
          (mask instanceof PDFRawStream && mask.dict.has(name("DecodeParms")))
        ) {
          skipped++;
          continue;
        }
        const data = filter === "DCTDecode" ? s.contents : decoded(s);
        if (
          filter !== "DCTDecode" &&
          data.length !== w * h * (cs === "DeviceRGB" ? 3 : 1)
        ) {
          skipped++;
          continue;
        }
        const out = await rasterize({
          width: w,
          height: h,
          data,
          encoding:
            filter === "DCTDecode"
              ? "jpeg"
              : cs === "DeviceRGB"
                ? "rgb"
                : "gray",
          alpha,
          targetWidth: target.width,
          targetHeight: target.height,
        });
        const dict: Record<string, string | number> = {
          Type: "XObject",
          Subtype: "Image",
          Width: target.width,
          Height: target.height,
          BitsPerComponent: 8,
          ColorSpace: "DeviceRGB",
        };
        const newMask = out.alpha
          ? doc.context.flateStream(out.alpha, {
              Type: "XObject",
              Subtype: "Image",
              Width: target.width,
              Height: target.height,
              BitsPerComponent: 8,
              ColorSpace: "DeviceGray",
            })
          : undefined;
        const replacement =
          out.encoding === "jpeg"
            ? doc.context.stream(out.data, { ...dict, Filter: "DCTDecode" })
            : doc.context.flateStream(out.data, dict);
        if (
          replacement.contents.length + (newMask?.contents.length || 0) >=
          s.contents.length +
            (mask instanceof PDFRawStream ? mask.contents.length : 0)
        )
          continue;
        if (newMask)
          replacement.dict.set(name("SMask"), doc.context.register(newMask));
        doc.context.assign(refs.get(s)!, replacement);
        resized++;
      } catch (e) {
        if (signal?.aborted) throw e;
        skipped++;
      }
    }
  else skipped = uses.size;
  for (const s of streams) {
    signal?.throwIfAborted();
    const ref = refs.get(s);
    if (!ref) continue;
    try {
      const source = binary(decoded(s)),
        rounded = roundPaths(source, settings.digits, formScales.get(s) || 1);
      if (rounded === source) continue;
      const replacement = doc.context.flateStream(bytes(rounded));
      for (const [key, value] of s.dict.entries())
        if (!["Length", "Filter", "DecodeParms"].includes(key.decodeText()))
          replacement.dict.set(key, value);
      doc.context.assign(ref, replacement);
    } catch {
      /* Retain unsupported streams. */
    }
  }
  // Copy only reachable page resources into a fresh document so superseded masks are not kept as orphans.
  const clean = await PDFDocument.create();
  const pages = await clean.copyPages(doc, doc.getPageIndices());
  pages.forEach((p) => clean.addPage(p));
  clean.setProducer("PDF Light for Figma");
  const output = await clean.save({ useObjectStreams: true });
  const result = output.length < input.length ? output : input;
  return { bytes: result, resized: result === input ? 0 : resized, skipped };
}
export async function combinePdfs(files: Uint8Array[]) {
  const output = await PDFDocument.create();
  for (const bytes of files) {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    for (const p of await output.copyPages(pdf, pdf.getPageIndices()))
      output.addPage(p);
  }
  output.setProducer("PDF Light for Figma");
  return output.save({ useObjectStreams: true });
}
