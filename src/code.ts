/// <reference types="@figma/plugin-typings" />
// Figma can relay UI messages through nested sandbox frames. Bind both directions
// to this run instead of relying on the browser MessageEvent.source identity.
const channel = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
figma.showUI(__html__.replace("__PDF_LIGHT_CHANNEL__", channel), {
  width: 440,
  height: 560,
  themeColors: true,
  title: "PDF Light",
});
let revision = 0,
  exporting = false,
  cancelled = false;
const send = (message: Record<string, unknown>) =>
  figma.ui.postMessage({ ...message, channel });
function selected() {
  return figma.currentPage.selection.filter(
    (n): n is FrameNode => n.type === "FRAME",
  );
}
let thumbnailTimer: ReturnType<typeof setTimeout> | undefined;
function selection() {
  revision++;
  send({
    type: "selection",
    revision,
    pageName: figma.currentPage.name,
    frames: selected().map((n) => ({
      id: n.id,
      name: n.name,
      width: n.width,
      height: n.height,
    })),
  });
  clearTimeout(thumbnailTimer);
  const rev = revision;
  thumbnailTimer = setTimeout(async () => {
    for (const n of selected().slice(0, 40)) {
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
let page = figma.currentPage;
page.on("nodechange", selection);
figma.on("selectionchange", selection);
figma.on("currentpagechange", () => {
  page.off("nodechange", selection);
  page = figma.currentPage;
  page.on("nodechange", selection);
  selection();
});
figma.on("close", () => {
  cancelled = true;
  page.off("nodechange", selection);
});
figma.ui.onmessage = async (message: unknown) => {
  if (!message || typeof message !== "object") return;
  const m = message as Record<string, unknown>;
  if (m.channel !== channel) return;
  if (m.type === "resize") {
    if (
      typeof m.height !== "number" ||
      !Number.isFinite(m.height) ||
      m.height <= 0
    )
      return;
    figma.ui.resize(440, Math.max(180, Math.min(840, Math.ceil(m.height))));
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
  else if (m.type === "export" && !exporting) {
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
    const ids = m.ids as string[],
      nodes = selected();
    if (
      !ids.length ||
      ids.length > 100 ||
      new Set(ids).size !== ids.length ||
      ids.length !== nodes.length ||
      ids.some((id) => !nodes.some((n) => n.id === id))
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
        const node = nodes.find((n) => n.id === ids[i])!;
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
