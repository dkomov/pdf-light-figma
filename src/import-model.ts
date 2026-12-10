export type Matrix = [number, number, number, number, number, number];
export type ImportLayer = { mask?: string } & (
  | { kind: "vector"; svg: string }
  | { kind: "image"; data: Uint8Array | number[]; matrix: Matrix }
  | {
      kind: "text";
      text: string;
      font: string;
      bold: boolean;
      italic: boolean;
      size: number;
      width: number;
      ascent: number;
      spacing?: { start: number; end: number; value: number }[];
      matrix: Matrix;
      color: string;
      opacity: number;
    }
);
export type ImportedPage = {
  number: number;
  width: number;
  height: number;
  layers: ImportLayer[];
  fallback?: string;
};
export const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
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
