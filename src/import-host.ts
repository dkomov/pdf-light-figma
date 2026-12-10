import type { ImportedPage, ImportLayer, Matrix } from "./import-model";
const normalize = (s: string) =>
  s
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
function validate(page: ImportedPage) {
  if (
    !page ||
    !Number.isInteger(page.number) ||
    page.number < 1 ||
    ![page.width, page.height].every(
      (n) => Number.isFinite(n) && n >= 1 && n <= 16000,
    ) ||
    !Array.isArray(page.layers) ||
    page.layers.length > 1500
  )
    throw new Error("importError");
  let bytes = 0;
  for (const l of page.layers) {
    bytes += l.mask?.length || 0;
    if (l.mask && (typeof l.mask !== "string" || l.mask.length > 2_000_000))
      throw new Error("importError");
    if (l.kind === "vector") {
      if (typeof l.svg !== "string" || l.svg.length > 2_000_000)
        throw new Error("importError");
      bytes += l.svg.length;
      continue;
    }
    if (
      !["image", "text"].includes(l.kind) ||
      !Array.isArray(l.matrix) ||
      l.matrix.length !== 6 ||
      !l.matrix.every((n) => Number.isFinite(n) && Math.abs(n) < 1e7)
    )
      throw new Error("importError");
    if (l.kind === "image") {
      if (
        (!Array.isArray(l.data) && !(l.data instanceof Uint8Array)) ||
        l.data.length > 64_000_000 ||
        l.data.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
      )
        throw new Error("importError");
      bytes += l.data.length;
    } else if (
      typeof l.text !== "string" ||
      l.text.length > 20000 ||
      typeof l.font !== "string" ||
      l.font.length > 500 ||
      !Number.isFinite(l.size) ||
      l.size <= 0 ||
      l.size > 4000 ||
      !Number.isFinite(l.width) ||
      l.width < 0 ||
      !Number.isFinite(l.ascent) ||
      !/^#[\da-f]{6}$/i.test(l.color) ||
      !Number.isFinite(l.opacity) ||
      l.opacity < 0 ||
      l.opacity > 1
    )
      throw new Error("importError");
    if (
      l.kind === "text" &&
      l.spacing &&
      (!Array.isArray(l.spacing) ||
        l.spacing.length > l.text.length ||
        l.spacing.some(
          (s) =>
            !Number.isInteger(s.start) ||
            !Number.isInteger(s.end) ||
            s.start < 0 ||
            s.end <= s.start ||
            s.end > l.text.length ||
            !Number.isFinite(s.value) ||
            Math.abs(s.value) > 4000,
        ))
    )
      throw new Error("importError");
  }
  if (bytes > 80_000_000) throw new Error("importTooLarge");
}
function matrixTransform(m: Matrix): Transform {
  return [
    [m[0], m[2], m[4]],
    [m[1], m[3], m[5]],
  ];
}
export function createImporter(
  api: PluginAPI,
  send: (m: Record<string, unknown>) => void,
  changed: () => void,
) {
  type Run = {
    job: number;
    total: number;
    next: number;
    target: PageNode;
    section?: SectionNode;
    fonts: Font[];
    warnings: Set<string>;
    fallback: number[];
    y: number;
    width: number;
    busy: boolean;
    oldSelection: readonly SceneNode[];
  };
  let run: Run | undefined;
  const rollback = () => {
    const r = run;
    run = undefined;
    if (r?.section && !r.section.removed) r.section.remove();
    if (r && api.currentPage === r.target)
      r.target.selection = r.oldSelection.filter((n) => !n.removed);
    changed();
  };
  const cancel = () => {
    const current = run;
    rollback();
    if (current)
      send({ type: "import-error", job: current.job, code: "cancelled" });
  };
  const check = (r: Run) => {
    if (run !== r || api.currentPage !== r.target) throw new Error("cancelled");
  };
  function fontFor(
    l: Extract<ImportLayer, { kind: "text" }>,
    r: Run,
  ): FontName {
    const name = normalize(l.font);
    const wantedStyle = (l.bold ? "bold" : "") + (l.italic ? "italic" : "");
    const exact = r.fonts.find(
      (f) =>
        normalize(f.fontName.family + f.fontName.style) === name ||
        normalize(f.fontName.family + "-" + f.fontName.style) === name,
    );
    if (exact) return exact.fontName;
    const sameFamily = r.fonts.filter(
      (f) =>
        normalize(f.fontName.family) === name ||
        name === normalize(f.fontName.family) + (wantedStyle || "regular"),
    );
    const styled = sameFamily.find(
      (f) => normalize(f.fontName.style) === (wantedStyle || "regular"),
    );
    if (styled) return styled.fontName;
    const aliases: Record<string, string> = {
      helvetica: "Arial",
      helveticabold: "Arial",
      helveticaoblique: "Arial",
      helveticaboldoblique: "Arial",
      timesroman: "Times New Roman",
      timesbold: "Times New Roman",
      timesitalic: "Times New Roman",
      timesbolditalic: "Times New Roman",
      courier: "Courier New",
      courierbold: "Courier New",
    };
    const family = aliases[name];
    const candidates = [
      ...(family ? [family] : []),
      ...(/[\u3040-\u30ff]/.test(l.text)
        ? ["Noto Sans JP"]
        : /[\uac00-\ud7af]/.test(l.text)
          ? ["Noto Sans KR"]
          : /[\u4e00-\u9fff]/.test(l.text)
            ? ["Noto Sans SC"]
            : []),
      "Inter",
    ];
    let chosen: Font | undefined;
    for (const family of candidates) {
      chosen =
        r.fonts.find(
          (f) =>
            f.fontName.family === family &&
            normalize(f.fontName.style) === (wantedStyle || "regular"),
        ) ||
        r.fonts.find(
          (f) => f.fontName.family === family && f.fontName.style === "Regular",
        );
      if (chosen) break;
    }
    if (!chosen) throw new Error("importFontsError");
    r.warnings.add(
      `${l.font} → ${chosen.fontName.family} ${chosen.fontName.style}`,
    );
    return chosen.fontName;
  }
  async function addLayer(l: ImportLayer, frame: FrameNode, r: Run) {
    check(r);
    let node: SceneNode;
    if (l.kind === "vector") {
      node = api.createNodeFromSvg(l.svg);
      frame.appendChild(node);
      node.x = node.y = 0;
      node.name = "Vector";
    } else if (l.kind === "image") {
      const image = api.createImage(new Uint8Array(l.data));
      const rect = api.createRectangle();
      frame.appendChild(rect);
      node = rect;
      const [a, b, c, d, e, f] = l.matrix;
      const width = Math.hypot(a, b),
        height = Math.hypot(c, d);
      if (width < 0.001 || height < 0.001) throw new Error("importError");
      rect.resize(width, height);
      rect.fills = [
        { type: "IMAGE", imageHash: image.hash, scaleMode: "FILL" },
      ];
      rect.relativeTransform = [
        [a / width, c / height, e],
        [b / width, d / height, f],
      ];
      rect.name = "Image";
    } else {
      const font = fontFor(l, r);
      await api.loadFontAsync(font);
      check(r);
      const text = api.createText();
      frame.appendChild(text);
      node = text;
      text.fontName = font;
      text.fontSize = l.size;
      text.textAutoResize = "WIDTH_AND_HEIGHT";
      text.lineHeight = { unit: "PIXELS", value: l.size };
      text.characters = l.text;
      for (const s of l.spacing || [])
        text.setRangeLetterSpacing(s.start, s.end, {
          unit: "PIXELS",
          value: s.value,
        });
      text.fills = [
        {
          type: "SOLID",
          color: {
            r: parseInt(l.color.slice(1, 3), 16) / 255,
            g: parseInt(l.color.slice(3, 5), 16) / 255,
            b: parseInt(l.color.slice(5, 7), 16) / 255,
          },
          opacity: l.opacity,
        },
      ];
      const m = [...l.matrix] as Matrix;
      // PDF has a baseline origin; Figma has a top-left text-box origin.
      // Keep native font metrics; never distort a substituted font to force-fit.
      m[4] -= m[2] * l.size * l.ascent;
      m[5] -= m[3] * l.size * l.ascent;
      text.relativeTransform = matrixTransform(m);
      text.name = l.text.slice(0, 100);
    }
    if (l.mask) {
      const mask = api.createNodeFromSvg(l.mask);
      frame.insertChild(frame.children.indexOf(node), mask);
      mask.x = mask.y = 0;
      mask.name = "Clip";
      mask.isMask = true;
      mask.maskType = "ALPHA";
      api.group([mask, node], frame).name = "Clipped content";
    }
  }
  return {
    get active() {
      return !!run;
    },
    cancel,
    async handle(m: Record<string, any>) {
      if (!String(m.type).startsWith("import-")) return false;
      if (m.type === "import-cancel") {
        if (run?.job === m.job) cancel();
        send({ type: "import-cancelled", job: m.job });
        return true;
      }
      if (m.type === "import-begin") {
        if (run) {
          send({ type: "import-error", job: m.job, code: "importBusy" });
          return true;
        }
        if (
          !Number.isSafeInteger(m.job) ||
          !Number.isInteger(m.total) ||
          m.total < 1 ||
          m.total > 50 ||
          typeof m.name !== "string" ||
          m.name.length > 200
        ) {
          send({ type: "import-error", job: m.job, code: "importError" });
          return true;
        }
        const r: Run = {
          job: m.job,
          total: m.total,
          next: 0,
          target: api.currentPage,
          fonts: [],
          warnings: new Set(),
          fallback: [],
          y: 32,
          width: 0,
          busy: true,
          oldSelection: [...api.currentPage.selection],
        };
        run = r;
        try {
          r.fonts = await api.listAvailableFontsAsync();
          check(r);
          const section = api.createSection();
          r.section = section;
          section.name = m.name || "PDF import";
          section.x = Math.max(
            api.viewport.center.x,
            ...r.target.children
              .filter((n) => n !== section)
              .map((n) => n.x + n.width + 100),
          );
          section.y = api.viewport.center.y;
          section.resizeWithoutConstraints(100, 100);
          r.busy = false;
          send({ type: "import-ready", job: r.job });
        } catch (e) {
          if (run === r) rollback();
          send({
            type: "import-error",
            job: m.job,
            code:
              e instanceof Error && e.message === "cancelled"
                ? "cancelled"
                : "importError",
          });
        }
        return true;
      }
      const r = run;
      if (!r || r.job !== m.job) return true;
      try {
        check(r);
        if (r.busy) throw new Error("importBusy");
        if (m.type === "import-page") {
          if (m.index !== r.next || r.next >= r.total)
            throw new Error("importError");
          validate(m.page);
          r.busy = true;
          const data = m.page as ImportedPage;
          const frame = api.createFrame();
          r.section!.appendChild(frame);
          frame.name = `${data.number} — ${m.label || "Page"}`;
          frame.resize(data.width, data.height);
          frame.x = 32;
          frame.y = r.y;
          frame.clipsContent = true;
          frame.fills = [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }];
          for (let i = 0; i < data.layers.length; i++) {
            await addLayer(data.layers[i], frame, r);
            if (i % 25 === 0)
              await new Promise((resolve) => setTimeout(resolve, 0));
            check(r);
          }
          r.y += data.height + 32;
          r.width = Math.max(r.width, data.width + 64);
          r.section!.resizeWithoutConstraints(r.width, r.y);
          r.next++;
          r.busy = false;
          if (data.fallback) r.fallback.push(data.number);
          send({ type: "import-page-done", job: r.job, index: m.index });
        } else if (m.type === "import-finish") {
          if (r.next !== r.total) throw new Error("importError");
          const section = r.section!;
          run = undefined;
          r.target.selection = [section];
          api.viewport.scrollAndZoomIntoView([section]);
          send({
            type: "import-done",
            job: r.job,
            count: r.total,
            fonts: [...r.warnings],
            fallback: r.fallback,
          });
          changed();
        }
      } catch (e) {
        if (run === r) rollback();
        send({
          type: "import-error",
          job: m.job,
          code:
            e instanceof Error &&
            [
              "cancelled",
              "importFontsError",
              "importTooLarge",
              "importBusy",
            ].includes(e.message)
              ? e.message
              : "importError",
        });
      }
      return true;
    },
  };
}
