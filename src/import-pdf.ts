import {
  getDocument,
  OPS,
  AnnotationMode,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import assets from "pdf-light:pdfjs-assets";
import {
  identity,
  multiply,
  type Matrix,
  type ImportLayer,
  type ImportedPage,
} from "./import-model";

// Resources are embedded at build time. Neither PDFs nor fonts leave the plugin.
class LocalDataFactory {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    const folder = (
      {
        cMapUrl: "cmaps",
        standardFontDataUrl: "standard_fonts",
        wasmUrl: "wasm",
      } as Record<string, string>
    )[kind];
    const encoded = assets[folder + "/" + filename];
    if (!encoded) throw new Error("Missing bundled PDF resource");
    return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  }
}
export function openPdf(data: Uint8Array, password?: string) {
  return getDocument({
    data,
    password,
    BinaryDataFactory: LocalDataFactory,
    useWorkerFetch: false,
    fontExtraProperties: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    verbosity: 0,
  });
}
export async function renderPage(
  page: PDFPageProxy,
  scale: number,
  signal?: AbortSignal,
) {
  const base = page.getViewport({ scale: 1 });
  scale = Math.min(
    scale,
    Math.sqrt(16_000_000 / (base.width * base.height)),
    8192 / Math.max(base.width, base.height),
  );
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({
    canvas,
    viewport,
    annotationMode: AnnotationMode.ENABLE,
  });
  const cancel = () => task.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal?.throwIfAborted();
    return canvas;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
async function png(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("importError"))),
      "image/png",
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
const safeColor = (value: unknown) =>
  typeof value === "string" && /^(#[\da-f]{6}|transparent)$/i.test(value)
    ? value
    : (() => {
        throw new Error("colors");
      })();
function pathData(data: number[] | Float32Array): string {
  let out = "";
  const names = ["M", "L", "C", "Q", "Z"],
    lengths = [2, 2, 6, 4, 0];
  for (let i = 0; i < data.length;) {
    const op = data[i++],
      n = lengths[op];
    if (n === undefined) throw new Error("paths");
    const values = Array.from(data.slice(i, i + n));
    if (values.length !== n || values.some((x) => !Number.isFinite(x)))
      throw new Error("paths");
    out += names[op] + values.join(" ") + " ";
    i += n;
  }
  return out;
}
type Clip = { d: string; matrix: Matrix; rule: string };
type State = {
  matrix: Matrix;
  fill: string;
  stroke: string;
  fillAlpha: number;
  strokeAlpha: number;
  lineWidth: number;
  cap: number;
  join: number;
  miter: number;
  dash: number[];
  phase: number;
  clips: Clip[];
  font: any;
  size: number;
  textMatrix: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  rise: number;
  hscale: number;
  charSpacing: number;
  wordSpacing: number;
  leading: number;
  textMode: number;
};
function initial(matrix: Matrix): State {
  return {
    matrix,
    fill: "#000000",
    stroke: "#000000",
    fillAlpha: 1,
    strokeAlpha: 1,
    lineWidth: 1,
    cap: 0,
    join: 0,
    miter: 10,
    dash: [],
    phase: 0,
    clips: [],
    font: null,
    size: 12,
    textMatrix: identity(),
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
    rise: 0,
    hscale: 1,
    charSpacing: 0,
    wordSpacing: 0,
    leading: 0,
    textMode: 0,
  };
}
const transform = (m: Matrix) => `matrix(${m.join(" ")})`;
function svgLayer(
  body: string,
  clips: Clip[],
  width: number,
  height: number,
): ImportLayer {
  const defs = clips
    .map(
      (c, i) =>
        `<clipPath id="c${i}" clipPathUnits="userSpaceOnUse"><path d="${c.d}" transform="${transform(c.matrix)}" clip-rule="${c.rule}"/></clipPath>`,
    )
    .join("");
  return {
    kind: "vector",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${clips.map((_, i) => `<g clip-path="url(#c${i})">`).join("")}${body}${clips.map(() => "</g>").join("")}</svg>`,
  };
}
function maskSvg(
  clips: Clip[],
  width: number,
  height: number,
): string | undefined {
  if (!clips.length) return undefined;
  const layer = svgLayer(
    `<rect width="${width}" height="${height}" fill="white"/>`,
    clips,
    width,
    height,
  );
  return layer.kind === "vector" ? layer.svg : undefined;
}
async function imageCanvas(img: any): Promise<HTMLCanvasElement> {
  if (
    !img ||
    img.width < 1 ||
    img.height < 1 ||
    img.width * img.height > 32_000_000
  )
    throw new Error("images");
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
  else {
    const rgba = new Uint8ClampedArray(img.width * img.height * 4);
    if (img.kind === 3) rgba.set(img.data);
    else if (img.kind === 2)
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        rgba[i] = img.data[j];
        rgba[i + 1] = img.data[j + 1];
        rgba[i + 2] = img.data[j + 2];
        rgba[i + 3] = 255;
      }
    else throw new Error("images");
    ctx.putImageData(new ImageData(rgba, c.width, c.height), 0, 0);
  }
  return c;
}
export async function convertPage(
  doc: PDFDocumentProxy,
  number: number,
  mode: "editable" | "images",
  signal: AbortSignal,
): Promise<ImportedPage> {
  const page = await doc.getPage(number),
    view = page.getViewport({ scale: 1 });
  if (
    view.width < 1 ||
    view.height < 1 ||
    Math.max(view.width, view.height) > 16000
  )
    throw new Error("importDimensions");
  // Render first: resolves fonts/images and provides an accurate fallback.
  const rendered = await renderPage(page, 2, signal);
  const output: ImportedPage = {
    number,
    width: view.width,
    height: view.height,
    layers: [],
  };
  try {
    if (mode === "images") throw new Error("imageMode");
    const annotations = await page.getAnnotations();
    if (annotations.some((a) => a.subtype !== "Link"))
      throw new Error("annotations");
    const ops = await page.getOperatorList();
    let state = initial(view.transform as Matrix),
      pendingClip = "";
    const stack: State[] = [];
    const emit = (layer: ImportLayer) => {
      output.layers.push(layer);
      if (output.layers.length > 1500) throw new Error("complexity");
    };
    const save = () =>
      stack.push({
        ...state,
        clips: [...state.clips],
        matrix: [...state.matrix],
        textMatrix: [...state.textMatrix],
      });
    const restore = () => {
      const saved = stack.pop();
      if (!saved) throw new Error("state");
      state = saved;
    };
    const setFont = (id: string, size: number) => {
      state.font = page.commonObjs.get(id);
      state.size = size;
      if (size < 0) throw new Error("text");
    };
    const moveText = (x: number, y: number) => {
      state.x = state.lineX += x;
      state.y = state.lineY += y;
    };
    for (let i = 0; i < ops.fnArray.length; i++) {
      signal.throwIfAborted();
      const op = ops.fnArray[i],
        a = ops.argsArray[i] || [];
      if (i % 100 === 0) await new Promise((r) => setTimeout(r, 0));
      switch (op) {
        case OPS.dependency:
        case OPS.setRenderingIntent:
        case OPS.setFlatness:
        case OPS.markPoint:
        case OPS.markPointProps:
        case OPS.beginMarkedContent:
        case OPS.endMarkedContent:
        case OPS.beginCompat:
        case OPS.endCompat:
          break;
        case OPS.beginMarkedContentProps:
          if (a[0] === "OC") throw new Error("optionalContent");
          break;
        case OPS.save:
          save();
          break;
        case OPS.restore:
          restore();
          break;
        case OPS.transform:
          state.matrix = multiply(state.matrix, a as Matrix);
          break;
        case OPS.setFillRGBColor:
          state.fill = safeColor(a[0]);
          break;
        case OPS.setStrokeRGBColor:
          state.stroke = safeColor(a[0]);
          break;
        case OPS.setFillTransparent:
          state.fill = "transparent";
          break;
        case OPS.setStrokeTransparent:
          state.stroke = "transparent";
          break;
        case OPS.setLineWidth:
          state.lineWidth = a[0];
          break;
        case OPS.setLineCap:
          state.cap = a[0];
          break;
        case OPS.setLineJoin:
          state.join = a[0];
          break;
        case OPS.setMiterLimit:
          state.miter = a[0];
          break;
        case OPS.setDash:
          state.dash = a[0];
          state.phase = a[1];
          break;
        case OPS.setGState:
          for (const [key, value] of a[0]) {
            if (key === "ca") state.fillAlpha = value;
            else if (key === "CA") state.strokeAlpha = value;
            else if (key === "LW") state.lineWidth = value;
            else if (key === "LC") state.cap = value;
            else if (key === "LJ") state.join = value;
            else if (key === "ML") state.miter = value;
            else if (key === "D") {
              state.dash = value[0];
              state.phase = value[1];
            } else if (key === "Font") setFont(value[0], value[1]);
            else if (
              (key === "BM" && value === "source-over") ||
              (key === "SMask" && !value) ||
              (key === "TR" && !value) ||
              key === "RI" ||
              key === "FL"
            ) {
            } else throw new Error("effects");
          }
          break;
        case OPS.clip:
          pendingClip = "nonzero";
          break;
        case OPS.eoClip:
          pendingClip = "evenodd";
          break;
        case OPS.constructPath: {
          const paint = a[0],
            d = pathData(a[1]?.[0] || []);
          const fills = [
            OPS.fill,
            OPS.eoFill,
            OPS.fillStroke,
            OPS.eoFillStroke,
            OPS.closeFillStroke,
            OPS.closeEOFillStroke,
          ].includes(paint);
          const strokes = [
            OPS.stroke,
            OPS.closeStroke,
            OPS.fillStroke,
            OPS.eoFillStroke,
            OPS.closeFillStroke,
            OPS.closeEOFillStroke,
          ].includes(paint);
          const rule = [
            OPS.eoFill,
            OPS.eoFillStroke,
            OPS.closeEOFillStroke,
          ].includes(paint)
            ? "evenodd"
            : "nonzero";
          if (strokes && state.lineWidth === 0) throw new Error("hairlines");
          if (fills || strokes)
            emit(
              svgLayer(
                `<path d="${d}" transform="${transform(state.matrix)}" fill="${fills ? state.fill : "none"}" fill-rule="${rule}" fill-opacity="${state.fillAlpha}" stroke="${strokes ? state.stroke : "none"}" stroke-opacity="${state.strokeAlpha}" stroke-width="${state.lineWidth}" stroke-linecap="${["butt", "round", "square"][state.cap]}" stroke-linejoin="${["miter", "round", "bevel"][state.join]}" stroke-miterlimit="${state.miter}" stroke-dasharray="${state.dash.join(" ") || "none"}" stroke-dashoffset="${state.phase}"/>`,
                state.clips,
                view.width,
                view.height,
              ),
            );
          else if (paint !== OPS.endPath) throw new Error("paths");
          if (pendingClip) {
            state.clips.push({
              d,
              matrix: [...state.matrix],
              rule: pendingClip,
            });
            pendingClip = "";
          }
          break;
        }
        case OPS.paintFormXObjectBegin:
          save();
          if (a[0]) state.matrix = multiply(state.matrix, a[0]);
          if (a[1]) {
            const [x0, y0, x1, y1] = a[1];
            state.clips.push({
              d: `M${x0} ${y0} L${x1} ${y0} L${x1} ${y1} L${x0} ${y1} Z`,
              matrix: [...state.matrix],
              rule: "nonzero",
            });
          }
          break;
        case OPS.paintFormXObjectEnd:
          restore();
          break;
        case OPS.beginText:
          state.textMatrix = identity();
          state.x = state.y = state.lineX = state.lineY = 0;
          break;
        case OPS.endText:
          break;
        case OPS.setFont:
          setFont(a[0], a[1]);
          break;
        case OPS.setTextMatrix:
          state.textMatrix = (
            typeof a[0] === "number" ? a : Array.from(a[0])
          ) as Matrix;
          state.x = state.y = state.lineX = state.lineY = 0;
          break;
        case OPS.setTextRenderingMode:
          state.textMode = a[0];
          break;
        case OPS.setTextRise:
          state.rise = a[0];
          break;
        case OPS.setCharSpacing:
          state.charSpacing = a[0];
          break;
        case OPS.setWordSpacing:
          state.wordSpacing = a[0];
          break;
        case OPS.setHScale:
          state.hscale = a[0] / 100;
          break;
        case OPS.setLeading:
          state.leading = -a[0];
          break;
        case OPS.moveText:
          moveText(a[0], a[1]);
          break;
        case OPS.setLeadingMoveText:
          state.leading = a[1];
          moveText(a[0], a[1]);
          break;
        case OPS.nextLine:
          moveText(0, state.leading);
          break;
        case OPS.showText: {
          const f = state.font;
          if (
            !f ||
            f.isType3Font ||
            f.vertical ||
            ![0, 3].includes(state.textMode)
          )
            throw new Error("text");
          let text = "",
            advance = 0,
            leading = 0;
          const spacing: { start: number; end: number; value: number }[] = [];
          for (const g of a[0]) {
            if (typeof g === "number") {
              const delta = -(g * state.size) / 1000;
              advance += delta;
              if (spacing.length) spacing[spacing.length - 1].value += delta;
              else leading += delta;
              continue;
            }
            if (
              g.accent ||
              !g.unicode ||
              /[\u0000-\u0008\ufffd]/.test(g.unicode)
            )
              throw new Error("text");
            const start = text.length;
            text += g.unicode;
            spacing.push({
              start,
              end: text.length,
              value: state.charSpacing + (g.isSpace ? state.wordSpacing : 0),
            });
            advance +=
              g.width * state.size * (f.fontMatrix?.[0] ?? 0.001) +
              state.charSpacing +
              (g.isSpace ? state.wordSpacing : 0);
          }
          if (advance < 0) throw new Error("text");
          if (
            text.trim() &&
            state.textMode !== 3 &&
            state.size > 0 &&
            state.fill !== "transparent" &&
            state.fillAlpha > 0
          ) {
            const matrix = multiply(multiply(state.matrix, state.textMatrix), [
              state.hscale,
              0,
              0,
              -1,
              state.x + leading * state.hscale,
              state.y + state.rise,
            ]);
            emit({
              kind: "text",
              text,
              font:
                f.name ||
                f.extra?.name ||
                f.systemFontInfo?.baseFontName ||
                f.fallbackName ||
                "Unknown",
              bold: !!f.bold,
              italic: !!f.italic,
              size: state.size,
              spacing: spacing.filter((s) => Math.abs(s.value) > 0.0001),
              width: advance,
              ascent: f.ascent || f.extra?.ascent || 0.8,
              matrix,
              color: state.fill,
              opacity: state.fillAlpha,
              mask: maskSvg(state.clips, view.width, view.height),
            });
          }
          state.x += advance * state.hscale;
          break;
        }
        case OPS.paintImageXObject:
        case OPS.paintInlineImageXObject: {
          const img =
            op === OPS.paintImageXObject
              ? (String(a[0]).startsWith("g_")
                  ? page.commonObjs
                  : page.objs
                ).get(a[0])
              : a[0];
          if (state.fillAlpha !== 1) throw new Error("imageOpacity");
          const c = await imageCanvas(img);
          const data = await png(c);
          c.width = c.height = 0;
          emit({
            kind: "image",
            data,
            matrix: multiply(state.matrix, [1, 0, 0, -1, 0, 1]),
            mask: maskSvg(state.clips, view.width, view.height),
          });
          break;
        }
        default:
          throw new Error("unsupported");
      }
    }
    if (stack.length || pendingClip) throw new Error("state");
  } catch (e) {
    signal.throwIfAborted();
    output.fallback =
      mode === "images"
        ? undefined
        : e instanceof Error
          ? e.message
          : "unsupported";
    output.layers = [
      {
        kind: "image",
        data: await png(rendered),
        matrix: [view.width, 0, 0, view.height, 0, 0],
      },
    ];
  } finally {
    rendered.width = rendered.height = 0;
    page.cleanup();
  }
  return output;
}
