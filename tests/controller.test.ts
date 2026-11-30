import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
const code = transformSync(readFileSync("src/code.ts", "utf8"), {
  loader: "ts",
  target: "es2017",
}).code;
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
    [440, 613],
    [440, 420],
    [440, 180],
    [440, 840],
  ]);
  for (const height of [NaN, Infinity, -1, 0, "600", null])
    await h.figma.ui.onmessage({ type: "resize", height });
  assert.equal(h.sizes.length, 4);
});
