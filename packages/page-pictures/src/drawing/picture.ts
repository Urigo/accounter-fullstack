export const QUALITY = 85;

/** What the picture fits into, in pixels: A4, with so many of them to an inch. */
export function boxOf(dpi: number) {
  const pixels = (millimetres: number) => Math.round((millimetres / 25.4) * dpi);
  return { width: pixels(210), height: pixels(297) };
}

export type Drawn =
  | { pages: number; picture: Buffer }
  | { error: 'NO_SUCH_PAGE'; pages: number }
  | { error: 'DAMAGED' | 'LOCKED' | 'TOO_LARGE' };
