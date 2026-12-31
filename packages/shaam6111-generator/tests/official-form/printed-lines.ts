/** The straight lines a blank form is printed with: the borders of its boxes and their cell marks. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

/** A horizontal or vertical line, in points from the page's top left corner */
export interface PrintedLine {
  page: number;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

type Matrix = [number, number, number, number, number, number];
type Point = [x: number, y: number];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** How many numbers follow each drawing step of a path: move, line, curve, quadratic, close */
const STEP_LENGTHS = [2, 2, 6, 4, 0];
const [MOVE, LINE, , , CLOSE] = [0, 1, 2, 3, 4];

/** The straight pieces of a path, as pdf.js encodes one */
function segments(path: ArrayLike<number>): [Point, Point][] {
  const found: [Point, Point][] = [];
  let start: Point = [0, 0];
  let at: Point = start;
  for (let index = 0; index < path.length;) {
    const step = path[index]!;
    const length = STEP_LENGTHS[step]!;
    const end: Point = step === CLOSE ? start : [path[index + length - 1]!, path[index + length]!];
    if (step === MOVE) {
      start = end;
    } else if (step === LINE || step === CLOSE) {
      found.push([at, end]);
    }
    at = end;
    index += length + 1;
  }
  return found;
}

export async function printedLines(pdf: Uint8Array): Promise<PrintedLine[]> {
  const document = await pdfjs.getDocument({ data: Uint8Array.from(pdf), verbosity: 0 }).promise;
  const lines: PrintedLine[] = [];
  for (let page = 1; page <= document.numPages; page += 1) {
    const content = await document.getPage(page);
    const height = content.view[3]!;
    const { fnArray, argsArray } = await content.getOperatorList();
    const saved: Matrix[] = [];
    let matrix: Matrix = [1, 0, 0, 1, 0, 0];
    for (const [index, operator] of fnArray.entries()) {
      const args = argsArray[index];
      if (operator === pdfjs.OPS.save) {
        saved.push(matrix);
      } else if (operator === pdfjs.OPS.restore) {
        matrix = saved.pop() ?? matrix;
      } else if (operator === pdfjs.OPS.transform) {
        matrix = multiply(matrix, args as Matrix);
      } else if (operator === pdfjs.OPS.constructPath && args[1][0]) {
        for (const ends of segments(args[1][0] as ArrayLike<number>)) {
          const [[ax, ay], [bx, by]] = ends.map(([x, y]): Point => [
            matrix[0] * x + matrix[2] * y + matrix[4],
            height - (matrix[1] * x + matrix[3] * y + matrix[5]),
          ]) as [Point, Point];
          if (Math.abs(ax - bx) < 0.1 || Math.abs(ay - by) < 0.1) {
            lines.push({
              page,
              x0: Math.min(ax, bx),
              x1: Math.max(ax, bx),
              top: Math.min(ay, by),
              bottom: Math.max(ay, by),
            });
          }
        }
      }
    }
  }
  return lines;
}
