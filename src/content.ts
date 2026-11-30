/** A conservative PDF content lexer. Strings/comments are opaque, never rounded. */
export type Token = {
  raw: string;
  start: number;
  end: number;
  kind: "number" | "name" | "value" | "operator";
};
export type Operation = { op: string; args: Token[] };
export function operations(source: string): Operation[] | null {
  const result: Operation[] = [];
  let args: Token[] = [];
  let i = 0;
  const delimiter = (c: string) => !c || /[\s\x00()[\]<>\/%]/.test(c);
  while (i < source.length) {
    if (/[\s\x00]/.test(source[i])) {
      i++;
      continue;
    }
    if (source[i] === "%") {
      while (i < source.length && !/[\r\n]/.test(source[i])) i++;
      continue;
    }
    const start = i;
    let kind: Token["kind"] = "value";
    if (source[i] === "(") {
      let depth = 1;
      i++;
      while (i < source.length && depth) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === "(") depth++;
        if (source[i] === ")") depth--;
        i++;
      }
      if (depth) return null;
    } else if (source[i] === "<" && source[i + 1] !== "<") {
      i = source.indexOf(">", i + 1);
      if (i < 0) return null;
      i++;
    } else if (source[i] === "/") {
      i++;
      while (!delimiter(source[i])) i++;
      kind = "name";
    } else if ("[]<>".includes(source[i])) {
      i +=
        source.slice(i, i + 2) === "<<" || source.slice(i, i + 2) === ">>"
          ? 2
          : 1;
    } else {
      while (!delimiter(source[i])) i++;
      if (i === start) return null;
      const raw = source.slice(start, i);
      kind = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)
        ? "number"
        : raw === "true" || raw === "false" || raw === "null"
          ? "value"
          : "operator";
    }
    const token = { raw: source.slice(start, i), start, end: i, kind };
    if (kind === "operator") {
      // Inline image bytes have no unambiguous general-purpose EI delimiter.
      if (token.raw === "BI" || token.raw === "ID" || token.raw === "EI")
        return null;
      result.push({ op: token.raw, args });
      args = [];
    } else args.push(token);
  }
  return args.length ? null : result;
}
export function roundPaths(
  source: string,
  digits: 1 | 2 | null,
  parentScale = 1,
): string {
  if (digits === null) return source;
  const ops = operations(source);
  if (!ops) return source;
  const arity: Record<string, number> = { m: 2, l: 2, c: 6, v: 4, y: 4, re: 4 };
  const edits: { start: number; end: number; value: string }[] = [];
  let ctm: Matrix = [...identity];
  const stack: Matrix[] = [];
  for (const { op, args } of ops) {
    if (op === "q") stack.push([...ctm]);
    else if (op === "Q") {
      if (!stack.length) return source;
      ctm = stack.pop()!;
    } else if (op === "cm") {
      if (args.length !== 6 || !args.every((a) => a.kind === "number"))
        return source;
      ctm = multiply(ctm, args.map((a) => Number(a.raw)) as Matrix);
    }
    const scale =
      parentScale *
      Math.max(Math.hypot(ctm[0], ctm[1]), Math.hypot(ctm[2], ctm[3]));
    const precision =
      digits + Math.max(0, Math.ceil(Math.log10(Math.max(1, scale))));
    if (!Number.isFinite(precision) || precision > 12) continue;
    if (arity[op] !== args.length || !args.every((a) => a.kind === "number"))
      continue;
    for (const a of args) {
      const n = Number(a.raw);
      if (!Number.isFinite(n) || Math.abs(n) > 1e12) continue;
      const value = String(Number(n.toFixed(precision)));
      if (value.length < a.raw.length) edits.push({ ...a, value });
    }
  }
  for (const e of edits.reverse())
    source = source.slice(0, e.start) + e.value + source.slice(e.end);
  return source;
}
export type Matrix = [number, number, number, number, number, number];
export const identity: Matrix = [1, 0, 0, 1, 0, 0];
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
export function targetSize(
  width: number,
  height: number,
  pointWidth: number,
  pointHeight: number,
  ppi: number,
) {
  const scale = Math.min(
    1,
    Math.max(
      (pointWidth * ppi) / 72 / width,
      (pointHeight * ppi) / 72 / height,
    ),
  );
  return {
    width: Math.max(1, Math.ceil(width * scale)),
    height: Math.max(1, Math.ceil(height * scale)),
  };
}
