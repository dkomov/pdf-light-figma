/// <reference types="@figma/plugin-typings" />
import { createImporter } from "./import-host";
// Figma can relay UI messages through nested sandbox frames. Bind both directions
// to this run instead of relying on the browser MessageEvent.source identity.
const channel = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
figma.showUI(__html__.replace("__PDF_LIGHT_CHANNEL__", channel), {
  width: 520,
  height: 650,
  themeColors: true,
  title: "PDF Light",
});
let revision = 0,
  exporting = false,
  cancelled = false;
const send = (message: Record<string, unknown>) =>
  figma.ui.postMessage({ ...message, channel });
type SelectedFrame = {
  node: FrameNode;
  sectionId?: string;
  sectionName?: string;
};
function selected() {
  const selection = figma.currentPage.selection;
  const selectedSections = selection.filter(
    (n): n is SectionNode => n.type === "SECTION",
  );
  const selectedSectionIds = new Set(selectedSections.map((n) => n.id));
  const covered = (node: SceneNode) => {
    let parent = node.parent;
    while (parent && parent.type !== "PAGE") {
      if (selectedSectionIds.has(parent.id)) return true;
      parent = parent.parent;
    }
    return false;
  };
  // Selecting a section and one of its descendants must never duplicate pages.
  const sections = selectedSections.filter((n) => !covered(n));
  const position = (n: SceneNode) =>
    n.absoluteBoundingBox ?? { x: n.x, y: n.y };
  const visualOrder = (a: SceneNode, b: SceneNode) => {
    const pa = position(a),
      pb = position(b);
    return pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
  };
  sections.sort(visualOrder);
  const frames: SelectedFrame[] = [];
  for (const section of sections) {
    const pages: FrameNode[] = [];
    const pending: SceneNode[] =
      section.visible === false ? [] : [...section.children];
    while (pending.length) {
      const n = pending.pop()!;
      if (n.visible === false) continue;
      if (n.type === "FRAME") pages.push(n);
      // Stop at page frames: their layout frames/components are page contents.
      else if (n.type === "SECTION" || n.type === "GROUP")
        pending.push(...n.children);
    }
    pages.sort(visualOrder);
    frames.push(
      ...pages.map((node) => ({
        node,
        sectionId: section.id,
        sectionName: section.name,
      })),
    );
  }
  frames.push(
    ...selection
      .filter((n): n is FrameNode => n.type === "FRAME" && !covered(n))
      .map((node) => ({ node })),
  );
  return {
    frames,
    sections: sections.map((n) => ({ id: n.id, name: n.name })),
  };
}
let thumbnailTimer: ReturnType<typeof setTimeout> | undefined;
function selection() {
  if (importer.active) return;
  revision++;
  const current = selected();
  send({
    type: "selection",
    revision,
    pageName: figma.currentPage.name,
    sections: current.sections,
    frames: current.frames.map(({ node, sectionId, sectionName }) => ({
      id: node.id,
      name: node.name,
      width: node.width,
      height: node.height,
      sectionId,
      sectionName,
    })),
  });
  clearTimeout(thumbnailTimer);
  const rev = revision;
  thumbnailTimer = setTimeout(async () => {
    for (const { node: n } of current.frames.slice(0, 40)) {
      if (rev !== revision || exporting) return;
      try {
        const data = await n.exportAsync({
          format: "PNG",
          constraint: { type: "WIDTH", value: 52 },
        });
        if (rev === revision)
          send({ type: "thumbnail", revision: rev, id: n.id, data });
      } catch {}
    }
  }, 250);
}
const importer = createImporter(figma, send, selection);
let page = figma.currentPage;
page.on("nodechange", selection);
figma.on("selectionchange", selection);
figma.on("currentpagechange", () => {
  if (importer.active) importer.cancel();
  page.off("nodechange", selection);
  page = figma.currentPage;
  page.on("nodechange", selection);
  selection();
});
figma.on("close", () => {
  if (importer.active) importer.cancel();
  cancelled = true;
  page.off("nodechange", selection);
});
figma.ui.onmessage = async (message: unknown) => {
  if (!message || typeof message !== "object") return;
  const m = message as Record<string, unknown>;
  if (m.channel !== channel) return;
  if (typeof m.type === "string" && m.type.startsWith("import-")) {
    if (exporting)
      send({ type: "import-error", job: m.job, code: "importBusy" });
    else await importer.handle(m);
    return;
  }
  if (m.type === "resize") {
    if (
      typeof m.height !== "number" ||
      !Number.isFinite(m.height) ||
      m.height <= 0
    )
      return;
    figma.ui.resize(520, Math.max(180, Math.min(650, Math.ceil(m.height))));
  } else if (m.type === "ready") {
    let locale = "en";
    try {
      locale = (await figma.clientStorage.getAsync("locale")) || "en";
    } catch {}
    send({ type: "locale", locale });
    selection();
  } else if (
    m.type === "locale" &&
    typeof m.locale === "string" &&
    ["en", "ru", "de", "fr", "es", "it", "zh-Hans", "ja", "ko"].includes(
      m.locale,
    )
  ) {
    try {
      await figma.clientStorage.setAsync("locale", m.locale);
    } catch {
      send({ type: "storage-error" });
    }
  } else if (m.type === "thanks")
    figma.openExternal(
      "https://www.paypal.com/donate/?hosted_button_id=V2NMP6RAC2EU2",
    );
  else if (m.type === "close") figma.closePlugin();
  else if (m.type === "validate") {
    send({
      type: m.revision === revision ? "validated" : "error",
      code: "changed",
      request: m.request,
      revision,
    });
  } else if (m.type === "cancel") cancelled = true;
  else if (m.type === "export" && !exporting && !importer.active) {
    const request = m.request;
    const rev = revision;
    if (
      m.revision !== revision ||
      !Array.isArray(m.ids) ||
      !m.ids.every((id) => typeof id === "string")
    ) {
      send({ type: "error", request, code: "changed" });
      return;
    }
    // The UI may exclude pages, but every requested page must still belong
    // to the current selection; duplicates and stale revisions remain invalid.
    const ids = m.ids as string[],
      nodes = selected().frames;
    if (
      !ids.length ||
      ids.length > 100 ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !nodes.some((n) => n.node.id === id))
    ) {
      send({ type: "error", request, code: "selectionError" });
      return;
    }
    exporting = true;
    cancelled = false;
    let total = 0;
    try {
      for (let i = 0; i < ids.length; i++) {
        if (cancelled || rev !== revision) throw new Error("changed");
        const { node, sectionId, sectionName } = nodes.find(
          (n) => n.node.id === ids[i],
        )!;
        const data = await node.exportAsync({
          format: "PDF",
          contentsOnly: true,
          colorProfile: "SRGB",
        });
        if (cancelled || rev !== revision) throw new Error("changed");
        total += data.byteLength;
        if (total > 200_000_000) throw new Error("tooLarge");
        send({
          type: "pdf",
          request,
          revision: rev,
          index: i,
          total: ids.length,
          name: node.name,
          sectionId,
          sectionName,
          data,
        });
      }
      send({ type: "exported", request, revision: rev });
    } catch (e) {
      send({
        type: "error",
        request,
        code: cancelled
          ? "cancelled"
          : e instanceof Error && ["changed", "tooLarge"].includes(e.message)
            ? e.message
            : "exportError",
      });
    } finally {
      exporting = false;
      send({ type: "idle", request });
    }
  }
};
