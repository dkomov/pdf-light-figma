import { test } from "node:test";
import assert from "node:assert/strict";
import { createImporter } from "../src/import-host";
import { type ImportedPage } from "../src/import-model";
function harness() {
  const nodes: any[] = [];
  let serial = 0;
  let deferred: Promise<void> | undefined;
  function node(type: string) {
    const n: any = {
      id: String(++serial),
      type,
      name: "",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      removed: false,
      children: [],
      appendChild(c: any) {
        if (c.parent) {
          c.parent.children = c.parent.children.filter((n: any) => n !== c);
        }
        c.parent = this;
        this.children.push(c);
      },
      insertChild(i: number, c: any) {
        this.appendChild(c);
        this.children.pop();
        this.children.splice(i, 0, c);
      },
      resize(w: number, h: number) {
        this.width = w;
        this.height = h;
      },
      resizeWithoutConstraints(w: number, h: number) {
        this.resize(w, h);
      },
      remove() {
        this.removed = true;
        for (const child of this.children) child.remove();
        if (this.parent)
          this.parent.children = this.parent.children.filter(
            (n: any) => n !== this,
          );
      },
    };
    nodes.push(n);
    return n;
  }
  const page = node("PAGE");
  page.selection = [];
  const existing = node("FRAME");
  page.appendChild(existing);
  page.selection = [existing];
  const api: any = {
    currentPage: page,
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView() {} },
    listAvailableFontsAsync: async () => [
      { fontName: { family: "Inter", style: "Regular" } },
    ],
    loadFontAsync: async () => {
      if (deferred) await deferred;
    },
    createSection: () => {
      const n = node("SECTION");
      page.appendChild(n);
      return n;
    },
    createFrame: () => node("FRAME"),
    createRectangle: () => node("RECTANGLE"),
    createText: () => node("TEXT"),
    createImage: () => ({ hash: "hash" }),
    createNodeFromSvg: () => node("FRAME"),
    group: (items: any[], parent: any) => {
      const n = node("GROUP");
      parent.appendChild(n);
      items.forEach((c) => n.appendChild(c));
      return n;
    },
  };
  const sent: any[] = [];
  const importer = createImporter(
    api,
    (m) => sent.push(m),
    () => {},
  );
  return {
    api,
    page,
    nodes,
    existing,
    sent,
    importer,
    delay(p: Promise<void>) {
      deferred = p;
    },
  };
}
const text: ImportedPage = {
  number: 1,
  width: 200,
  height: 300,
  layers: [
    {
      kind: "text",
      text: "Editable",
      font: "UnknownFont",
      bold: false,
      italic: false,
      size: 16,
      width: 60,
      ascent: 0.8,
      matrix: [1, 0, 0, 1, 20, 40],
      color: "#102030",
      opacity: 1,
    },
  ],
};
test("native import creates a section, preserves text and reports substituted fonts", async () => {
  const h = harness();
  await h.importer.handle({
    type: "import-begin",
    job: 1,
    name: "Report",
    total: 1,
  });
  await h.importer.handle({
    type: "import-page",
    job: 1,
    index: 0,
    page: text,
    label: "Page",
  });
  await h.importer.handle({ type: "import-finish", job: 1 });
  assert.equal(h.sent[h.sent.length - 1].type, "import-done");
  assert.deepEqual(h.sent[h.sent.length - 1].fonts, [
    "UnknownFont → Inter Regular",
  ]);
  assert.equal(h.page.children.length, 2);
  assert.equal(h.page.selection[0].name, "Report");
  assert.equal(h.nodes.find((n) => n.type === "TEXT").characters, "Editable");
  assert.equal(h.importer.active, false);
});
test("out-of-order pages roll back only the incomplete section", async () => {
  const h = harness();
  await h.importer.handle({
    type: "import-begin",
    job: 1,
    name: "Report",
    total: 2,
  });
  await h.importer.handle({
    type: "import-page",
    job: 1,
    index: 1,
    page: text,
  });
  assert.equal(h.sent[h.sent.length - 1].type, "import-error");
  assert.deepEqual(h.page.children, [h.existing]);
  assert.deepEqual(h.page.selection, [h.existing]);
});
test("cancellation during font loading leaves no orphaned layers", async () => {
  const h = harness();
  let release!: () => void;
  h.delay(new Promise<void>((r) => (release = r)));
  await h.importer.handle({
    type: "import-begin",
    job: 1,
    name: "Report",
    total: 1,
  });
  const pending = h.importer.handle({
    type: "import-page",
    job: 1,
    index: 0,
    page: text,
  });
  h.importer.cancel();
  release();
  await pending;
  assert.deepEqual(h.page.children, [h.existing]);
  assert.equal(h.nodes.filter((n) => n.type === "TEXT").length, 0);
  assert.equal(h.importer.active, false);
});
test("invalid payloads and nonfinite transforms are rejected before creating page layers", async () => {
  const h = harness();
  await h.importer.handle({
    type: "import-begin",
    job: 1,
    name: "Report",
    total: 1,
  });
  await h.importer.handle({
    type: "import-page",
    job: 1,
    index: 0,
    page: {
      ...text,
      layers: [{ ...text.layers[0], matrix: [NaN, 0, 0, 1, 0, 0] }],
    },
  });
  assert.equal(h.sent[h.sent.length - 1].type, "import-error");
  assert.deepEqual(h.page.children, [h.existing]);
});
test("switching pages cancels instead of inserting into a different page", async () => {
  const h = harness();
  await h.importer.handle({
    type: "import-begin",
    job: 1,
    name: "Report",
    total: 1,
  });
  h.api.currentPage = { selection: [], children: [] };
  await h.importer.handle({
    type: "import-page",
    job: 1,
    index: 0,
    page: text,
  });
  assert.equal(h.sent[h.sent.length - 1].code, "cancelled");
  assert.deepEqual(h.page.children, [h.existing]);
});
