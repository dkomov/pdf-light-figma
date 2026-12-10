import { importUI } from "./import-ui";
import catalog from "./locales.json";
import { optimizePdf, type Settings } from "./pdf";
import {
  exportGroups,
  packagePdfs,
  type ExportMode,
  type ExportPage,
} from "./export";
import { rasterize } from "./raster";
import { filename } from "./files";
import fileIcon from "./assets/file.svg";
import heartIcon from "./assets/heart.svg";
import refreshIcon from "./assets/refresh.svg";
import gripIcon from "./assets/grip.svg";
import chevronIcon from "./assets/chevron.svg";
import toggleIcon from "./assets/toggle.svg";
import eyeIcon from "./assets/eye.svg";
import eyeOffIcon from "./assets/eye-off.svg";
type Locale = keyof typeof catalog.locales;
type Key = keyof typeof catalog.locales.en;
type Frame = ExportPage & { id: string; width: number; height: number };
type Section = { id: string; name: string };
type Prepared = {
  bytes: Uint8Array;
  before: number;
  skipped: number;
  revision: number;
  merge: boolean;
};
const app = document.querySelector<HTMLElement>("#app")!;
app.innerHTML =
  '<nav class="mode-tabs" aria-label="PDF Light"><button id="mode-export" type="button">Export</button><button id="mode-import" type="button">Import</button></nav><div id="export-panel"></div><div id="import-panel" hidden></div><footer id="app-footer" class="app-footer"></footer>';
const root = document.querySelector<HTMLElement>("#export-panel")!;
const footer = document.querySelector<HTMLElement>("#app-footer")!;
let importSelection = { selected: 0, total: 0 };
let activeMode: "export" | "import" = "export",
  importBusy = false;
let importView: ReturnType<typeof importUI>;
let locale: Locale = "en",
  frames: Frame[] = [],
  sections: Section[] = [],
  bySection = true,
  revision = 0,
  settings: Settings = { ppi: 144, digits: null, merge: true },
  title = "PDF Light",
  pageName = "",
  customTitle = false,
  menu = false,
  busy = false,
  hostBusy = false,
  status: Key | "" = "",
  progress = 0,
  request = 0;
let result: Prepared | undefined,
  abort: AbortController | undefined,
  incoming: (ExportPage & { bytes: Uint8Array })[] = [];
let dragId = "";
const thumbs = new Map<string, string>();
const excluded = new Set<string>();
const includedFrames = () => frames.filter((f) => !excluded.has(f.id));
const channel = "__PDF_LIGHT_CHANNEL__";
const send = (message: Record<string, unknown>) =>
  parent.postMessage({ pluginMessage: { ...message, channel } }, "*");
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
function t(key: Key, vars: Record<string, string | number> = {}) {
  let s: string = catalog.locales[locale][key];
  for (const [k, v] of Object.entries(vars))
    s = s.split(`{${k}}`).join(String(v));
  return s;
}
function size(bytes: number) {
  return (
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
      bytes / 1_000_000,
    ) + (locale === "fr" ? " Mo" : locale === "ru" ? " МБ" : " MB")
  );
}
function icon(src: string) {
  return `<span class="icon" aria-hidden="true"><img src="${esc(src)}" alt=""></span>`;
}
function invalidate() {
  abort?.abort();
  if (hostBusy) send({ type: "cancel" });
  busy = false;
  result = undefined;
  incoming = [];
  request++;
  progress = 0;
  status = "";
}
function updateTitle() {
  if (customTitle) return;
  const first = includedFrames()[0] ?? frames[0];
  title = filename(
    [pageName, sectionMode() ? first?.sectionName || first?.name : first?.name]
      .filter(Boolean)
      .join(" - "),
  ).slice(0, -4);
}
function sectionMode() {
  return sections.length > 0 && bySection;
}
function exportMode(): ExportMode {
  return sectionMode() ? "sections" : settings.merge ? "merged" : "frames";
}
function singlePdf() {
  return (
    exportMode() === "merged" ||
    (sectionMode() &&
      exportGroups(includedFrames(), "sections", pageName).length === 1)
  );
}
function groupFrames() {
  if (!sectionMode()) return;
  frames = [
    ...sections.flatMap((s) => frames.filter((f) => f.sectionId === s.id)),
    ...frames.filter((f) => !f.sectionId),
  ];
}
function canMove(from: number, to: number) {
  return (
    from >= 0 &&
    to >= 0 &&
    from < frames.length &&
    to < frames.length &&
    (!sectionMode() || frames[from].sectionId === frames[to].sectionId)
  );
}
function move(from: number, to: number) {
  if (busy || hostBusy || !canMove(from, to)) return;
  const f = frames.splice(from, 1)[0];
  frames.splice(to, 0, f);
  updateTitle();
  invalidate();
  render();
}
function renderFooter() {
  const included = includedFrames();
  const count =
    activeMode === "import"
      ? importSelection.total
        ? t("importSelected", {
            n: importSelection.selected,
            total: importSelection.total,
          })
        : ""
      : frames.length
        ? t("pages", {
            files: included.length
              ? exportGroups(included, exportMode(), pageName).length
              : 0,
            n: included.length,
          })
        : "";
  footer.innerHTML = `<div class="footer"><button class="thanks" id="thanks">${icon(heartIcon)}${esc(t("thanks"))}</button><span>${esc(count)}</span><button class="language" id="language" aria-label="${esc(t("language"))}" aria-haspopup="listbox" aria-expanded="${menu}" ${busy || hostBusy || importBusy ? "disabled" : ""}>${catalog.locales[locale].code}${icon(chevronIcon)}</button>${
    menu
      ? `<div class="language-menu"><h2>${esc(t("language"))}</h2><div role="listbox" aria-label="${esc(t("language"))}">${Object.entries(
          catalog.locales,
        )
          .map(
            ([id, l]) =>
              `<button role="option" aria-selected="${id === locale}" data-locale="${id}" lang="${id}"><span>${l.name}</span><small>${l.code}${id === locale ? " ✓" : ""}</small></button>`,
          )
          .join("")}</div><p class="muted">${esc(t("langHint"))}</p></div>`
      : ""
  }</div>`;
  footer.querySelector<HTMLButtonElement>("#thanks")!.onclick = () =>
    send({ type: "thanks" });
  footer.querySelector<HTMLButtonElement>("#language")!.onclick = () => {
    menu = !menu;
    renderFooter();
    if (menu)
      footer.querySelector<HTMLButtonElement>("[aria-selected=true]")?.focus();
  };
  footer.querySelectorAll<HTMLButtonElement>("[data-locale]").forEach(
    (b) =>
      (b.onclick = () => {
        locale = b.dataset.locale as Locale;
        menu = false;
        send({ type: "locale", locale });
        render();
        importView.render();
        footer.querySelector<HTMLButtonElement>("#language")?.focus();
      }),
  );
}
function updateTabs() {
  for (const mode of ["export", "import"] as const) {
    const button = document.querySelector<HTMLButtonElement>("#mode-" + mode)!;
    button.textContent = t(mode === "export" ? "tabExport" : "tabImport");
    button.setAttribute("aria-pressed", String(activeMode === mode));
    button.disabled = busy || hostBusy || importBusy;
    button.onclick = () => {
      activeMode = mode;
      menu = false;
      root.hidden = mode !== "export";
      document.querySelector<HTMLElement>("#import-panel")!.hidden =
        mode !== "import";
      updateTabs();
      if (mode === "import") importView.render();
      renderFooter();
      window.scrollTo(0, 0);
    };
  }
}
function render() {
  updateTabs();
  const active = document.activeElement?.id;
  // Rebuilding the list replaces its scroll container. Keep both scroll
  // positions across eye toggles, thumbnails, translations and progress updates.
  const listTop = root.querySelector(".frames")?.scrollTop ?? 0;
  const windowTop = window.scrollY;
  const disabled = busy || hostBusy;
  document.documentElement.lang = locale;
  const choices = (
    group: "ppi" | "digits",
    values: (number | null)[],
    labels: Key[],
    display: string[],
  ) =>
    `<div class="options" role="radiogroup" aria-label="${esc(t(group === "ppi" ? "raster" : "vector"))}">${values.map((v, i) => `<button class="option" role="radio" aria-checked="${settings[group] === v}" data-group="${group}" data-value="${v}" ${disabled ? "disabled" : ""}><strong>${display[i]}</strong><span>${esc(t(labels[i]))}</span></button>`).join("")}</div>`;
  const pdf = singlePdf();
  const included = includedFrames();
  const emptySections = sections.filter(
    (s) => !frames.some((f) => f.sectionId === s.id),
  ).length;
  const frameRow = (f: Frame, i: number) => {
    const enabled = !excluded.has(f.id);
    const pageNumber =
      included
        .filter((n) => !sectionMode() || n.sectionId === f.sectionId)
        .findIndex((n) => n.id === f.id) + 1;
    return `<div class="frame${enabled ? "" : " excluded"}" data-id="${esc(f.id)}"><button class="drag-handle" id="reorder-${esc(f.id)}" data-reorder="${i}" draggable="${!disabled}" aria-label="${esc(t("reorderPage") + ": " + f.name)}" title="${esc(t("reorderHint"))}" ${disabled ? "disabled" : ""}>${icon(gripIcon)}</button>${thumbs.has(f.id) ? `<img class="thumbnail" style="padding:0" alt="" src="${thumbs.get(f.id)}">` : '<span class="thumbnail" aria-hidden="true"><i></i><i></i><i></i></span>'}<div class="frame-label"><p class="frame-name">${esc(f.name)}</p><p class="muted">${Math.round(f.width)} × ${Math.round(f.height)} px</p></div><small class="page-number">${enabled ? String(pageNumber).padStart(2, "0") : "—"}</small><button class="include-page" id="include-${esc(f.id)}" data-include="${esc(f.id)}" aria-label="${esc(t("includePage") + ": " + f.name)}" aria-pressed="${enabled}" title="${esc(t(enabled ? "excludePageAction" : "includePageAction"))}" ${disabled ? "disabled" : ""}>${icon(enabled ? eyeIcon : eyeOffIcon)}</button></div>`;
  };
  const frameList = sectionMode()
    ? [
        ...sections.map((s) => {
          const members = frames
            .map((f, i) => ({ f, i }))
            .filter(({ f }) => f.sectionId === s.id);
          if (!members.length) return "";
          return `<div class="section-group"><div class="section-heading"><h3>${esc(s.name)}</h3><small>${esc(t("sectionPages", { n: members.filter(({ f }) => !excluded.has(f.id)).length }))}</small></div>${members.map(({ f, i }) => frameRow(f, i)).join("")}</div>`;
        }),
        frames.some((f) => !f.sectionId)
          ? `<div class="section-group"><div class="section-heading"><h3>${esc(t("standalone"))}</h3></div>${frames.map((f, i) => (f.sectionId ? "" : frameRow(f, i))).join("")}</div>`
          : "",
      ].join("")
    : frames.map((f, i) => frameRow(f, i)).join("");
  root.innerHTML = `
 ${
   frames.length
     ? `<div class="settings"><section><div class="heading"><h2>${esc(t(sections.length ? "sectionsSelected" : "selected", { n: sections.length || frames.length }))}</h2><small>${esc(t("page"))}</small></div><p class="muted order-hint">${esc(t(sectionMode() ? "sectionOrder" : "order"))}</p><div class="frames-panel"><div class="frames">${frameList}</div></div></section>
 <section>${sections.length ? `<div class="combine section-toggle"><div><h2 id="sections-label">${esc(t("bySection"))}</h2><small>${esc(t("bySectionHint"))}</small></div><button class="toggle" id="by-section" role="switch" aria-labelledby="sections-label" aria-checked="${bySection}" ${disabled ? "disabled" : ""}><img src="${esc(toggleIcon)}" alt=""></button></div>` : ""}${sectionMode() ? "" : `<div class="combine"><div><h2 id="merge-label">${esc(t("merge"))}</h2><small>${esc(t("mergeHint"))}</small></div><button class="toggle" id="merge" role="switch" aria-labelledby="merge-label" aria-checked="${settings.merge}" ${disabled ? "disabled" : ""}><img src="${esc(toggleIcon)}" alt=""></button></div>`}<label class="filename">${icon(fileIcon)}<input id="filename" aria-label="${esc(t("filename"))}" value="${esc(title)}" maxlength="120" ${disabled ? "disabled" : ""}><span class="muted">${pdf ? ".pdf" : ".zip"}</span></label>${pdf ? "" : `<p class="muted setting-hint">${esc(t("zipHint"))}</p>`}</section>
 <section><div class="heading"><h2>${esc(t("raster"))}</h2><small>${esc(t("resolution"))}</small></div>${choices("ppi", [288, 144, 72], ["high", "medium", "low"], ["288 ppi", "144 ppi", "72 ppi"])}<p class="muted setting-hint">${esc(t("rasterHint"))}</p></section>
 <section><div class="heading"><h2>${esc(t("vector"))}</h2><small>${esc(t("precision"))}</small></div>${choices("digits", [null, 2, 1], ["original", "mild", "strong"], ["0.001", "0.01", "0.1"])}<p class="muted setting-hint">${esc(t("vectorHint"))}</p></section></div>`
     : `<section class="empty"><div class="empty-mark" aria-hidden="true">#</div><h2>${esc(t("emptyTitle"))}</h2><p>${esc(t("emptyBody"))}</p><small><strong>Shift</strong> ${esc(t("emptyShift"))}</small></section>`
 }
 <section class="summary"><div class="estimate"><div><p class="muted">${esc(t(result ? "actualSize" : "estimated"))}</p><div class="figures"><span class="size">${result ? size(result.bytes.length) : "—"}</span>${result ? `<small>${esc(t("before", { size: size(result.before) }))}</small>` : ""}</div></div>${frames.length ? `<button class="calculate" id="calculate" ${disabled || !included.length ? "disabled" : ""}>${icon(refreshIcon)}${esc(t("calculate"))}</button>` : ""}</div>
 <div class="status" role="status" aria-live="polite">${status ? esc(t(status)) : ""}</div>${busy ? `<div class="progress" role="progressbar" aria-label="${esc(t("busy"))}" aria-valuenow="${Math.round(progress * 100)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${progress * 100}%"></span></div><button class="cancel" id="cancel">${esc(t("cancel"))}</button>` : ""}
 ${result?.skipped ? `<p class="warning">${esc(t("partial"))}</p>` : ""}<button class="primary" id="export" ${!included.length || disabled ? "disabled" : ""}>${esc(t(result ? "download" : "export"))}${result ? " " + (result.merge ? "PDF" : "ZIP") : ""}</button>
 ${frames.length && !included.length ? `<p class="warning" role="status">${esc(t("allExcluded"))}</p>` : ""}${emptySections ? `<p class="warning">${esc(t("emptySections", { n: emptySections }))}</p>` : ""}${!frames.length ? `<p class="muted" style="text-align:center">${esc(t("emptyHelp"))}</p>` : ""}</section>`;
  renderFooter();
  root
    .querySelector<HTMLButtonElement>("#calculate")
    ?.addEventListener("click", prepare);
  root.querySelector<HTMLButtonElement>("#export")!.onclick = () => {
    if (result) download();
    else prepare();
  };
  root
    .querySelector<HTMLButtonElement>("#cancel")
    ?.addEventListener("click", () => {
      invalidate();
      status = "cancelled";
      render();
    });
  root
    .querySelector<HTMLInputElement>("#filename")
    ?.addEventListener("input", (e) => {
      title = (e.target as HTMLInputElement).value;
      customTitle = !!title.trim();
      updateTitle();
    });
  root
    .querySelector<HTMLButtonElement>("#by-section")
    ?.addEventListener("click", () => {
      bySection = !bySection;
      groupFrames();
      updateTitle();
      invalidate();
      render();
    });
  root
    .querySelector<HTMLButtonElement>("#merge")
    ?.addEventListener("click", () => {
      settings.merge = !settings.merge;
      invalidate();
      render();
    });
  root.querySelectorAll<HTMLButtonElement>("[data-group]").forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.group === "ppi")
          settings.ppi = Number(b.dataset.value) as Settings["ppi"];
        else
          settings.digits =
            b.dataset.value === "null"
              ? null
              : (Number(b.dataset.value) as 1 | 2);
        invalidate();
        render();
      }),
  );
  root.querySelectorAll<HTMLButtonElement>("[data-include]").forEach((b) => {
    b.onclick = () => {
      if (busy || hostBusy) return;
      const id = b.dataset.include!;
      if (excluded.has(id)) excluded.delete(id);
      else excluded.add(id);
      invalidate();
      updateTitle();
      render();
    };
  });
  root.querySelectorAll<HTMLButtonElement>("[data-reorder]").forEach((b) => {
    b.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const from = Number(b.dataset.reorder);
      move(from, from + (e.key === "ArrowUp" ? -1 : 1));
    };
  });
  root.querySelectorAll<HTMLElement>(".frame").forEach((el) => {
    el.ondragstart = (e) => {
      if (disabled || !(e.target as Element).closest(".drag-handle")) {
        e.preventDefault();
        return;
      }
      dragId = el.dataset.id!;
      e.dataTransfer?.setData("text/plain", dragId);
    };
    el.ondragover = (e) => {
      e.preventDefault();
      const from = frames.findIndex((f) => f.id === dragId);
      const to = frames.findIndex((f) => f.id === el.dataset.id);
      if (!disabled && canMove(from, to)) el.classList.add("drag-over");
    };
    el.ondragleave = () => el.classList.remove("drag-over");
    el.ondragend = () => {
      dragId = "";
      root
        .querySelectorAll(".drag-over")
        .forEach((n) => n.classList.remove("drag-over"));
    };
    el.ondrop = (e) => {
      e.preventDefault();
      el.classList.remove("drag-over");
      const from = frames.findIndex((f) => f.id === dragId),
        to = frames.findIndex((f) => f.id === el.dataset.id);
      if (from >= 0) move(from, to);
      dragId = "";
    };
  });
  if (active && active !== "filename")
    document.getElementById(active)?.focus({ preventScroll: true });
  const list = root.querySelector(".frames");
  if (list) list.scrollTop = listTop;
  window.scrollTo(0, windowTop);
}
function prepare() {
  if (busy || hostBusy || !includedFrames().length) return;
  invalidate();
  busy = true;
  hostBusy = true;
  abort = new AbortController();
  status = "busy";
  render();
  send({
    type: "export",
    request,
    revision,
    ids: includedFrames().map((f) => f.id),
  });
}
async function process(job: number) {
  const controller = abort!,
    chosen = { ...settings },
    mode = exportMode(),
    chosenPage = pageName,
    source = incoming;
  incoming = [];
  let skipped = 0;
  const optimized: Uint8Array[] = [];
  try {
    for (let i = 0; i < source.length; i++) {
      controller.signal.throwIfAborted();
      const out = await optimizePdf(
        source[i].bytes,
        chosen,
        rasterize,
        controller.signal,
      );
      optimized.push(out.bytes);
      skipped += out.skipped;
      progress = 0.4 + (0.5 * (i + 1)) / source.length;
      render();
      await new Promise((r) => setTimeout(r, 0));
    }
    const packaged = await packagePdfs(
      source,
      source.map((s) => s.bytes),
      optimized,
      mode,
      chosenPage,
      controller.signal,
    );
    if (job !== request) return;
    result = {
      bytes: packaged.bytes,
      before: packaged.before,
      skipped,
      revision,
      merge: packaged.singlePdf,
    };
    busy = false;
    progress = 1;
    status = "done";
    render();
  } catch (e) {
    if (job !== request) return;
    busy = false;
    status = controller.signal.aborted ? "cancelled" : "exportError";
    render();
  }
}
function download() {
  if (!result || result.revision !== revision) return;
  send({ type: "validate", request, revision });
}
function saveDownload() {
  if (!result || result.revision !== revision) return;
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(result.bytes)], {
      type: result.merge ? "application/pdf" : "application/zip",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename(title, result.merge ? "pdf" : "zip");
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
window.addEventListener("message", (event) => {
  const m = event.data?.pluginMessage;
  if (!m || m.channel !== channel || typeof m.type !== "string") return;
  if (m.type.startsWith("import-")) {
    importView.handle(m);
    return;
  }
  if (m.type === "locale" && m.locale in catalog.locales) {
    locale = m.locale;
    render();
    importView?.render();
  } else if (m.type === "selection") {
    const old = frames;
    const hadSections = sections.length > 0;
    sections = Array.isArray(m.sections) ? m.sections : [];
    if (!hadSections && sections.length) bySection = true;
    invalidate();
    revision = m.revision;
    pageName = typeof m.pageName === "string" ? m.pageName : "";
    const next = m.frames as Frame[];
    for (const id of excluded)
      if (!next.some((f) => f.id === id)) excluded.delete(id);
    frames = [
      ...old
        .filter((f) => next.some((n) => n.id === f.id))
        .map((f) => next.find((n) => n.id === f.id)!),
      ...next.filter((n) => !old.some((f) => f.id === n.id)),
    ];
    groupFrames();
    updateTitle();
    for (const url of thumbs.values()) URL.revokeObjectURL(url);
    thumbs.clear();
    render();
  } else if (m.type === "thumbnail" && m.revision === revision) {
    thumbs.set(
      m.id,
      URL.createObjectURL(
        new Blob([new Uint8Array(m.data)], { type: "image/png" }),
      ),
    );
    if (!busy && document.activeElement?.id !== "filename") render();
  } else if (m.type === "idle") {
    hostBusy = false;
    render();
  } else if (m.type === "storage-error") {
    status = "storageError";
    render();
  } else if (m.request === request) {
    if (m.type === "pdf" && busy && m.revision === revision) {
      incoming[m.index] = {
        name: m.name,
        sectionId: m.sectionId,
        sectionName: m.sectionName,
        bytes: new Uint8Array(m.data),
      };
      progress = (0.4 * (m.index + 1)) / m.total;
      render();
    } else if (m.type === "exported" && busy && m.revision === revision)
      void process(request);
    else if (m.type === "validated" && m.revision === revision) saveDownload();
    else if (m.type === "error") {
      abort?.abort();
      busy = false;
      hostBusy = false;
      result = undefined;
      incoming = [];
      status = m.code in catalog.locales.en ? m.code : "exportError";
      render();
    }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu) {
    menu = false;
    renderFooter();
    footer.querySelector<HTMLButtonElement>("#language")?.focus();
  } else if (menu && ["ArrowDown", "ArrowUp"].includes(e.key)) {
    e.preventDefault();
    const opts = [
      ...footer.querySelectorAll<HTMLButtonElement>("[data-locale]"),
    ];
    const i = opts.indexOf(document.activeElement as HTMLButtonElement);
    opts[
      (i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length
    ]?.focus();
  }
});
document.addEventListener("click", (e) => {
  if (menu && !(e.target as Element).closest(".language-menu,#language")) {
    menu = false;
    renderFooter();
  }
});
// Keep both modes at 520 × 650; only a shorter screen can reduce the height.
let lastHeight = 0;
let resizeFrame = 0;
function fitWindow() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    const available = window.screen.availHeight;
    const limit = available > 0 ? Math.max(240, available - 160) : 650;
    const height = Math.min(650, limit);
    if (height === lastHeight) return;
    lastHeight = height;
    send({ type: "resize", height });
  });
}
importView = importUI(
  document.querySelector<HTMLElement>("#import-panel")!,
  (key, vars) =>
    t(key in catalog.locales.en ? (key as Key) : "importError", vars),
  send,
  (value) => {
    importBusy = value;
    updateTabs();
    renderFooter();
  },
  (value) => {
    importSelection = value;
    renderFooter();
  },
);
render();
fitWindow();
window.addEventListener("resize", fitWindow);
send({ type: "ready" });
