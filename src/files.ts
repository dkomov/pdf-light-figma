export function filename(value: string, extension = "pdf") {
  const stem =
    value
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
      .replace(/[. ]+$/g, "")
      .replace(/\.(pdf|zip)$/i, "")
      .trim()
      .slice(0, 120) || "PDF Light";
  return `${stem}.${extension}`;
}
export function uniqueNames(values: string[]) {
  const used = new Set<string>();
  return values.map((v) => {
    const base = filename(v).slice(0, -4);
    let n = `${base}.pdf`,
      i = 2;
    while (used.has(n.toLowerCase())) n = `${base} (${i++}).pdf`;
    used.add(n.toLowerCase());
    return n;
  });
}
