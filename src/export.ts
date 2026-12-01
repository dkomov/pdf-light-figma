import { zipSync } from "fflate";
import { uniqueNames } from "./files";
import { combinePdfs } from "./pdf";

export type ExportMode = "merged" | "frames" | "sections";
export type ExportPage = {
  name: string;
  sectionId?: string;
  sectionName?: string;
};

// Membership is identified by section ID, never by its editable display name.
export function exportGroups(
  pages: ExportPage[],
  mode: ExportMode,
  pageName: string,
) {
  if (mode === "merged")
    return [{ name: pageName, indices: pages.map((_, i) => i) }];
  const groups: { name: string; indices: number[] }[] = [];
  const sections = new Map<string, number>();
  pages.forEach((page, index) => {
    if (mode === "sections" && page.sectionId) {
      let group = sections.get(page.sectionId);
      if (group === undefined) {
        group = groups.length;
        sections.set(page.sectionId, group);
        groups.push({
          name: [pageName, page.sectionName].filter(Boolean).join(" - "),
          indices: [],
        });
      }
      groups[group].indices.push(index);
    } else
      groups.push({
        name:
          mode === "sections"
            ? [pageName, page.name].filter(Boolean).join(" - ")
            : page.name,
        indices: [index],
      });
  });
  return groups;
}

export async function packagePdfs(
  pages: ExportPage[],
  originals: Uint8Array[],
  optimized: Uint8Array[],
  mode: ExportMode,
  pageName: string,
  signal?: AbortSignal,
) {
  if (
    !pages.length ||
    pages.length !== originals.length ||
    pages.length !== optimized.length
  )
    throw new Error("Incomplete PDF export");
  const groups = exportGroups(pages, mode, pageName);
  const names = uniqueNames(groups.map((g) => g.name));
  const files: Record<string, Uint8Array> = Object.create(null);
  let before = 0;
  for (const [i, group] of groups.entries()) {
    signal?.throwIfAborted();
    const join = async (input: Uint8Array[]) =>
      group.indices.length === 1
        ? input[group.indices[0]]
        : combinePdfs(group.indices.map((n) => input[n]));
    files[names[i]] = await join(optimized);
    before += (await join(originals)).length;
  }
  signal?.throwIfAborted();
  // Preserve the existing separate-frame ZIP behavior, even for one frame.
  const singlePdf =
    mode === "merged" || (mode === "sections" && groups.length === 1);
  return {
    bytes: singlePdf ? files[names[0]] : zipSync(files, { level: 0 }),
    before,
    singlePdf,
  };
}
