import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
const code = buildSync({
  entryPoints: ["src/code.ts"],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2017",
}).outputFiles[0].text;
function harness(
  exportAsync: () => Promise<Uint8Array> = async () =>
    new Uint8Array([1, 2, 3]),
) {
  const sent: any[] = [];
  const sizes: number[][] = [];
  let channel = "";
  const events: Record<string, Function> = {};
  const pageEvents: Record<string, Function> = {};
  const node = {
    id: "1",
    name: "Cover",
    type: "FRAME",
    width: 100,
    height: 200,
    exportAsync,
  };
  const page = {
    name: "White papers",
    selection: [node],
    on: (t: string, f: Function) => (pageEvents[t] = f),
    off: () => {},
  };
  const figma: any = {
    currentPage: page,
    ui: {
      postMessage: (m: any) => sent.push(m),
      resize: (w: number, h: number) => sizes.push([w, h]),
    },
    showUI: (html: string) => {
      channel = html;
    },
    on: (t: string, f: Function) => (events[t] = f),
    clientStorage: {
      getAsync: async () => undefined,
      setAsync: async () => {},
    },
    closePlugin: () => {},
    openExternal: () => {},
  };
  runInNewContext(code, {
    figma,
    __html__: "__PDF_LIGHT_CHANNEL__",
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const receive = figma.ui.onmessage;
  figma.ui.onmessage = (message: object) => receive({ ...message, channel });
  return { figma, sent, events, pageEvents, receive, sizes };
}
test("controller defaults to English and exports current selected frames in requested order", async () => {
  const h = harness();
  await h.figma.ui.onmessage({ type: "ready" });
  assert.equal(h.sent[0].locale, "en");
  const revision = h.sent[1].revision;
  await h.figma.ui.onmessage({
    type: "export",
    ids: ["1"],
    request: 7,
    revision,
  });
  assert.deepEqual(
    h.sent.filter((m) => m.type === "pdf").map((m) => [m.request, m.name]),
    [[7, "Cover"]],
  );
  assert.equal(h.sent[h.sent.length - 1].type, "idle");
});
test("controller rejects stale revisions and unselected frames", async () => {
  const h = harness();
  await h.figma.ui.onmessage({ type: "ready" });
  await h.figma.ui.onmessage({
    type: "export",
    ids: ["1"],
    request: 1,
    revision: 0,
  });
  assert.equal(h.sent[h.sent.length - 1].code, "changed");
  await h.figma.ui.onmessage({
    type: "export",
    ids: ["other"],
    request: 2,
    revision: 1,
  });
  assert.equal(h.sent[h.sent.length - 1].code, "selectionError");
  assert.equal(h.sent.filter((m) => m.type === "pdf").length, 0);
});
test("a changed document discards an in-flight native export", async () => {
  let finish!: (x: Uint8Array) => void;
  const h = harness(() => new Promise<Uint8Array>((r) => (finish = r)));
  await h.figma.ui.onmessage({ type: "ready" });
  const pending = h.figma.ui.onmessage({
    type: "export",
    ids: ["1"],
    request: 1,
    revision: 1,
  });
  h.pageEvents.nodechange();
  finish(new Uint8Array([1]));
  await pending;
  assert.equal(h.sent.filter((m) => m.type === "pdf").length, 0);
  assert.equal(h.sent.find((m) => m.type === "error").code, "changed");
  assert.equal(h.sent[h.sent.length - 1].type, "idle");
});

test("controller ignores messages from another plugin run", async () => {
  const h = harness();
  await h.receive({ type: "ready", channel: "wrong-run" });
  assert.equal(h.sent.length, 0);
  await h.figma.ui.onmessage({ type: "ready" });
  assert.ok(h.sent.length > 0);
  assert.ok(
    h.sent.every((m) => typeof m.channel === "string" && m.channel.length > 10),
  );
});

test("window resizes to content with fixed width and safe height bounds", async () => {
  const h = harness();
  for (const height of [612.2, 420, 20, 2000])
    await h.figma.ui.onmessage({ type: "resize", height });
  assert.deepEqual(h.sizes, [
    [520, 613],
    [520, 420],
    [520, 180],
    [520, 650],
  ]);
  for (const height of [NaN, Infinity, -1, 0, "600", null])
    await h.figma.ui.onmessage({ type: "resize", height });
  assert.equal(h.sizes.length, 4);
});

function frame(id: string, x = 0, y = 0): any {
  return {
    id,
    name: id,
    type: "FRAME",
    width: 100,
    height: 200,
    visible: true,
    absoluteBoundingBox: { x, y, width: 100, height: 200 },
    exportAsync: async () => new Uint8Array([1, 2, 3]),
    children: [],
  };
}
function container(
  id: string,
  type: string,
  children: any[],
  x = 0,
  y = 0,
): any {
  const node = {
    id,
    name: id,
    type,
    children,
    visible: true,
    absoluteBoundingBox: { x, y, width: 1000, height: 1000 },
  };
  children.forEach((n) => (n.parent = node));
  return node;
}
test("sections expand to visible page frames, deduplicate selected descendants and preserve section identity", async () => {
  const h = harness();
  const a = frame("A", 200, 0),
    b = frame("B", 0, 0),
    c = frame("C", 0, 400);
  const hidden = frame("Hidden");
  hidden.visible = false;
  const inner = frame("Layout frame");
  inner.parent = a;
  a.children = [inner];
  const nested = container("Nested", "SECTION", [c]);
  const group = container("Group", "GROUP", [a, b]);
  const s1 = container("Report", "SECTION", [nested, group, hidden]);
  const s2 = container("Other", "SECTION", [frame("D")], 1500);
  const loose = frame("Loose");
  h.figma.currentPage.selection = [s2, nested, s1, a, inner, loose];
  await h.figma.ui.onmessage({ type: "ready" });
  const selected = h.sent.find((m) => m.type === "selection");
  assert.deepEqual(
    Array.from(selected.sections, (s: any) => s.id),
    ["Report", "Other"],
  );
  assert.deepEqual(
    Array.from(selected.frames, (f: any) => f.id),
    ["B", "A", "C", "D", "Loose"],
  );
  const ids = ["C", "A", "B", "D", "Loose"];
  await h.figma.ui.onmessage({
    type: "export",
    ids,
    request: 9,
    revision: selected.revision,
  });
  assert.deepEqual(
    h.sent.filter((m) => m.type === "pdf").map((m) => [m.name, m.sectionId]),
    [
      ["C", "Report"],
      ["A", "Report"],
      ["B", "Report"],
      ["D", "Other"],
      ["Loose", undefined],
    ],
  );
});
test("empty sections are reported and section expansion still enforces the 100-page limit", async () => {
  const h = harness();
  h.figma.currentPage.selection = [container("Empty", "SECTION", [])];
  await h.figma.ui.onmessage({ type: "ready" });
  assert.equal(h.sent[h.sent.length - 1].frames.length, 0);
  assert.equal(h.sent[h.sent.length - 1].sections[0].name, "Empty");
  h.figma.currentPage.selection = [
    container(
      "Huge",
      "SECTION",
      Array.from({ length: 101 }, (_, i) => frame(String(i))),
    ),
  ];
  h.events.selectionchange();
  const selected = h.sent[h.sent.length - 1];
  await h.figma.ui.onmessage({
    type: "export",
    request: 1,
    revision: selected.revision,
    ids: Array.from(selected.frames, (f: any) => f.id),
  });
  assert.equal(h.sent[h.sent.length - 1].code, "selectionError");
});
test("changing section contents invalidates an in-flight export", async () => {
  const h = harness();
  let finish!: (x: Uint8Array) => void;
  const f = frame("Page");
  f.exportAsync = () => new Promise<Uint8Array>((r) => (finish = r));
  h.figma.currentPage.selection = [container("Section", "SECTION", [f])];
  await h.figma.ui.onmessage({ type: "ready" });
  const pending = h.figma.ui.onmessage({
    type: "export",
    request: 1,
    revision: 1,
    ids: ["Page"],
  });
  h.pageEvents.nodechange();
  finish(new Uint8Array([1]));
  await pending;
  assert.equal(h.sent.filter((m) => m.type === "pdf").length, 0);
  assert.equal(h.sent.find((m) => m.type === "error").code, "changed");
});

test("export accepts an included subset in requested order without exporting excluded pages", async () => {
  const h = harness();
  const a = frame("A"),
    b = frame("B"),
    c = frame("C");
  const exported: string[] = [];
  for (const f of [a, b, c])
    f.exportAsync = async (options: any) => {
      if (options.format === "PDF") exported.push(f.id);
      return new Uint8Array([1]);
    };
  h.figma.currentPage.selection = [container("Report", "SECTION", [a, b, c])];
  await h.figma.ui.onmessage({ type: "ready" });
  await h.figma.ui.onmessage({
    type: "export",
    ids: ["C", "A"],
    request: 1,
    revision: 1,
  });
  assert.deepEqual(exported, ["C", "A"]);
  assert.deepEqual(
    h.sent
      .filter((m) => m.type === "pdf")
      .map((m) => [m.name, m.sectionId, m.index, m.total]),
    [
      ["C", "Report", 0, 2],
      ["A", "Report", 1, 2],
    ],
  );
});

test("included subsets still reject empty, duplicate and unselected IDs", async () => {
  const h = harness();
  await h.figma.ui.onmessage({ type: "ready" });
  for (const ids of [[], ["1", "1"], ["1", "outside"]]) {
    await h.figma.ui.onmessage({
      type: "export",
      ids,
      request: 1,
      revision: 1,
    });
    assert.equal(h.sent[h.sent.length - 1].code, "selectionError");
  }
  assert.equal(h.sent.filter((m) => m.type === "pdf").length, 0);
});
