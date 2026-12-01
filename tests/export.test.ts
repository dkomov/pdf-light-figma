import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import { packagePdfs, type ExportPage } from "../src/export";
async function pdf(width: number) {
  const doc = await PDFDocument.create();
  doc.addPage([width, 200]);
  return doc.save();
}
async function widths(bytes: Uint8Array) {
  return (await PDFDocument.load(bytes)).getPages().map((p) => p.getWidth());
}
test("one PDF per section keeps reordered pages and distinguishes identical section names", async () => {
  const pages: ExportPage[] = [
    { name: "Third", sectionId: "A", sectionName: "Report" },
    { name: "First", sectionId: "A", sectionName: "Report" },
    { name: "Other", sectionId: "B", sectionName: "Report" },
    { name: "Second", sectionId: "A", sectionName: "Report" },
    { name: "Loose" },
  ];
  const bytes = await Promise.all([333, 111, 444, 222, 555].map(pdf));
  const out = await packagePdfs(
    pages,
    bytes,
    bytes,
    "sections",
    "White papers",
  );
  assert.equal(out.singlePdf, false);
  const files = unzipSync(out.bytes);
  assert.deepEqual(Object.keys(files), [
    "White papers - Report.pdf",
    "White papers - Report (2).pdf",
    "White papers - Loose.pdf",
  ]);
  assert.deepEqual(
    await widths(files["White papers - Report.pdf"]),
    [333, 111, 222],
  );
  assert.deepEqual(await widths(files["White papers - Report (2).pdf"]), [444]);
  assert.deepEqual(await widths(files["White papers - Loose.pdf"]), [555]);
});
test("a single section downloads as a multipage PDF; frame mode still downloads a ZIP", async () => {
  const pages = ["A", "B"].map((name) => ({
    name,
    sectionId: "S",
    sectionName: "Section",
  }));
  const bytes = await Promise.all([100, 200].map(pdf));
  const out = await packagePdfs(pages, bytes, bytes, "sections", "Page");
  assert.equal(out.singlePdf, true);
  assert.deepEqual(await widths(out.bytes), [100, 200]);
  const separate = await packagePdfs(
    pages.slice(0, 1),
    bytes.slice(0, 1),
    bytes.slice(0, 1),
    "frames",
    "Page",
  );
  assert.equal(separate.singlePdf, false);
  assert.deepEqual(Object.keys(unzipSync(separate.bytes)), ["A.pdf"]);
  const merged = await packagePdfs(
    pages.map((p, i) => ({ ...p, sectionId: String(i) })),
    bytes,
    bytes,
    "merged",
    "Page",
  );
  assert.equal(merged.singlePdf, true);
  assert.deepEqual(await widths(merged.bytes), [100, 200]);
});
test("packaging stops on cancellation and rejects incomplete output", async () => {
  const bytes = await pdf(100);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    packagePdfs(
      [{ name: "A" }],
      [bytes],
      [bytes],
      "sections",
      "Page",
      controller.signal,
    ),
    { name: "AbortError" },
  );
  await assert.rejects(
    packagePdfs([{ name: "A" }], [bytes], [], "sections", "Page"),
    /Incomplete/,
  );
});
