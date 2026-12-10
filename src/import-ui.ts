import catalog from "./locales.json";
import { openPdf, renderPage, convertPage } from "./import-pdf";
import type {
  PDFDocumentProxy,
  PDFDocumentLoadingTask,
} from "pdfjs-dist/types/src/display/api";
type Translate = (key: any, vars?: Record<string, string | number>) => string;
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function importUI(
  root: HTMLElement,
  t: Translate,
  send: (m: Record<string, unknown>) => void,
  lock: (busy: boolean) => void,
  chooseLocale: (locale: string) => void,
) {
  let doc: PDFDocumentProxy | undefined,
    loading: PDFDocumentLoadingTask | undefined,
    file: File | undefined;
  let generation = 0,
    job = 0,
    busy = false,
    progress = "",
    error = "",
    passwordRequired = false,
    mode: "editable" | "images" = "editable";
  let controller = new AbortController();
  const selected = new Set<number>(),
    thumbs = new Map<number, string>();
  let hostError = "";
  let report:
    { count: number; fonts: string[]; fallback: number[] } | undefined;
  const waiters = new Map<
    string,
    {
      resolve: (m: any) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  function wait(type: string, signal: AbortSignal) {
    return new Promise<any>((resolve, reject) => {
      const finish = (e?: Error, m?: unknown) => {
        clearTimeout(timer);
        waiters.delete(type);
        signal.removeEventListener("abort", cancel);
        e ? reject(e) : resolve(m);
      };
      const cancel = () => finish(new Error("cancelled"));
      const timer = setTimeout(
        () => finish(new Error("importTimeout")),
        120000,
      );
      waiters.set(type, {
        resolve: (m) => finish(undefined, m),
        reject: (e) => finish(e),
        timer,
      });
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel();
    });
  }
  const setBusy = (value: boolean) => {
    busy = value;
    lock(value);
  };
  async function load(next: File, password?: string) {
    const token = ++generation;
    controller.abort();
    controller = new AbortController();
    setBusy(true);
    await loading?.destroy();
    if (token !== generation) return;
    loading = undefined;
    doc = undefined;
    file = next;
    selected.clear();
    thumbs.clear();
    report = undefined;
    error = "";
    passwordRequired = false;
    if (next.size > 50_000_000) {
      error = "importTooLarge";
      setBusy(false);
      render();
      return;
    }
    setBusy(true);
    progress = t("importLoading");
    render();
    try {
      loading = openPdf(new Uint8Array(await next.arrayBuffer()), password);
      doc = await loading.promise;
      if (token !== generation) return;
      if (doc.numPages > 50) throw new Error("importLimit");
      for (let n = 1; n <= doc.numPages; n++) selected.add(n);
      render();
      for (let n = 1; n <= doc.numPages; n++) {
        controller.signal.throwIfAborted();
        const page = await doc.getPage(n);
        const v = page.getViewport({ scale: 1 });
        const canvas = await renderPage(page, 100 / v.width, controller.signal);
        thumbs.set(n, canvas.toDataURL());
        canvas.width = canvas.height = 0;
        page.cleanup();
        progress = t("importPreviewProgress", { n, total: doc.numPages });
        render();
      }
      progress = "";
    } catch (e) {
      if (token !== generation) return;
      passwordRequired = (e as Error).name === "PasswordException";
      error = passwordRequired
        ? "importPasswordNeeded"
        : controller.signal.aborted
          ? "cancelled"
          : e instanceof Error && e.message === "importLimit"
            ? "importLimit"
            : "importReadError";
      await loading?.destroy();
      loading = undefined;
      doc = undefined;
      selected.clear();
      thumbs.clear();
    } finally {
      if (token === generation) {
        setBusy(false);
        render();
      }
    }
  }
  async function start() {
    if (!doc || !selected.size || busy) return;
    controller = new AbortController();
    const signal = controller.signal;
    const current = ++job;
    hostError = "";
    error = "";
    report = undefined;
    setBusy(true);
    progress = t("importPreparing");
    render();
    try {
      const ready = wait("import-ready", signal);
      send({
        type: "import-begin",
        job: current,
        total: selected.size,
        name: (file?.name || "PDF").replace(/\.pdf$/i, ""),
      });
      await ready;
      let index = 0;
      for (const number of [...selected].sort((a, b) => a - b)) {
        signal.throwIfAborted();
        progress = t("importProgress", { n: index + 1, total: selected.size });
        render();
        const page = await convertPage(doc, number, mode, signal);
        signal.throwIfAborted();
        const done = wait("import-page-done", signal);
        send({
          type: "import-page",
          job: current,
          index,
          page,
          label: t("importPage"),
        });
        await done;
        index++;
      }
      const done = wait("import-done", signal);
      send({ type: "import-finish", job: current });
      report = await done;
      progress = "";
    } catch (e) {
      send({ type: "import-cancel", job: current });
      error =
        hostError ||
        (signal.aborted
          ? "cancelled"
          : e instanceof Error
            ? e.message
            : "importError");
      progress = "";
    } finally {
      setBusy(false);
      render();
    }
  }
  function render() {
    const active = document.activeElement?.id,
      top = root.querySelector(".import-pages")?.scrollTop || 0,
      windowTop = window.scrollY;
    root.innerHTML = `<div class="import-content"><div class="heading"><h2>${esc(t("importTitle"))}</h2><small>${esc(t("importLocal"))}</small></div>
      <label class="import-drop" id="import-drop"><strong>${esc(file?.name || t("importChoose"))}</strong><span>${esc(t("importDropHint"))}</span><input id="import-file" type="file" accept=".pdf,application/pdf" ${busy ? "disabled" : ""}></label>
      ${passwordRequired ? `<form id="import-password-form"><label>${esc(t("importPassword"))}<input id="import-password" type="password" autocomplete="off" required></label><button class="primary">${esc(t("importUnlock"))}</button></form>` : ""}
      ${
        doc
          ? `<div class="heading"><h2>${esc(t("importSelected", { n: selected.size, total: doc.numPages }))}</h2><div class="import-select"><button id="import-all" ${busy ? "disabled" : ""}>${esc(t("importAll"))}</button><button id="import-none" ${busy ? "disabled" : ""}>${esc(t("importNone"))}</button></div></div><div class="frames-panel"><div class="frames import-pages">${Array.from(
              { length: doc.numPages },
              (_, i) => {
                const n = i + 1;
                return `<label class="frame import-page"><input id="import-page-${n}" type="checkbox" data-page="${n}" ${selected.has(n) ? "checked" : ""} ${busy ? "disabled" : ""}>${thumbs.has(n) ? `<img alt="" src="${thumbs.get(n)}">` : '<span class="import-placeholder"></span>'}<span>${esc(t("importPage"))} ${n}</span></label>`;
              },
            ).join("")}</div></div>
      <fieldset class="import-modes"><legend>${esc(t("importAs"))}</legend><label><input type="radio" name="import-mode" value="editable" ${mode === "editable" ? "checked" : ""} ${busy ? "disabled" : ""}>${esc(t("importEditable"))}</label><label><input type="radio" name="import-mode" value="images" ${mode === "images" ? "checked" : ""} ${busy ? "disabled" : ""}>${esc(t("importImages"))}</label></fieldset><p class="muted">${esc(t(mode === "editable" ? "importEditableHint" : "importImagesHint"))}</p>`
          : ""
      }
      <p class="muted">${esc(t("importLimits"))}</p>
      ${error ? `<p class="warning" role="alert">${esc(t(error))}</p>` : ""}
      ${busy ? `<p role="status">${esc(progress)}</p><button class="cancel" id="import-cancel">${esc(t("cancel"))}</button>` : `<button id="import-start" class="primary" ${!doc || !selected.size ? "disabled" : ""}>${esc(t("importStart"))}</button>`}
      ${report ? `<div class="import-report" role="status"><strong>${esc(t("importDone", { n: report.count }))}</strong>${report.fallback.length ? `<p>${esc(t("importFallback", { pages: report.fallback.join(", ") }))}</p>` : ""}${report.fonts.length ? `<p>${esc(t("importFontReport"))}</p><ul>${report.fonts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}<p class="muted">${esc(t("importCheckText"))}</p></div>` : ""}<label class="import-language">${esc(t("language"))}<select id="import-language" ${busy ? "disabled" : ""}>${Object.entries(
        catalog.locales,
      )
        .map(
          ([id, l]) =>
            `<option value="${id}" ${id === document.documentElement.lang ? "selected" : ""}>${l.name}</option>`,
        )
        .join("")}</select></label></div>`;
    root.querySelector<HTMLSelectElement>("#import-language")!.onchange = (e) =>
      chooseLocale((e.target as HTMLSelectElement).value);
    root.querySelector<HTMLInputElement>("#import-file")!.onchange = (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) void load(f);
    };
    const drop = root.querySelector<HTMLElement>("#import-drop")!;
    drop.ondragover = (e) => {
      e.preventDefault();
    };
    drop.ondrop = (e) => {
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f && !busy) void load(f);
    };
    root
      .querySelector("#import-password-form")
      ?.addEventListener("submit", (e) => {
        e.preventDefault();
        if (file)
          void load(
            file,
            root.querySelector<HTMLInputElement>("#import-password")!.value,
          );
      });
    root.querySelectorAll<HTMLInputElement>("[data-page]").forEach(
      (input) =>
        (input.onchange = () => {
          const n = Number(input.dataset.page);
          input.checked ? selected.add(n) : selected.delete(n);
          report = undefined;
          render();
        }),
    );
    root.querySelectorAll<HTMLInputElement>("[name=import-mode]").forEach(
      (input) =>
        (input.onchange = () => {
          mode = input.value as typeof mode;
          report = undefined;
          render();
        }),
    );
    root.querySelector("#import-all")?.addEventListener("click", () => {
      for (let n = 1; n <= doc!.numPages; n++) selected.add(n);
      render();
    });
    root.querySelector("#import-none")?.addEventListener("click", () => {
      selected.clear();
      render();
    });
    root
      .querySelector("#import-start")
      ?.addEventListener("click", () => void start());
    root.querySelector("#import-cancel")?.addEventListener("click", () => {
      controller.abort();
      if (loading && !doc) void loading.destroy();
      send({ type: "import-cancel", job });
    });
    if (active) document.getElementById(active)?.focus({ preventScroll: true });
    const list = root.querySelector(".import-pages");
    if (list) list.scrollTop = top;
    window.scrollTo(0, windowTop);
  }
  render();
  return {
    render,
    handle(m: any) {
      if (m.job !== job) return;
      if (m.type === "import-error") {
        hostError = m.code || "importError";
        controller.abort();
        for (const w of [...waiters.values()])
          w.reject(new Error(m.code || "importError"));
      } else waiters.get(m.type)?.resolve(m);
    },
  };
}
