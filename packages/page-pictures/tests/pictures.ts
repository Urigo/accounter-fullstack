import sharp from 'sharp';

export type Box = { left: number; top: number; width: number; height: number };

const NAMES = ['black', 'blue', 'green', 'cyan', 'red', 'magenta', 'yellow', 'white'];

/** The colour in the middle of every cell of a grid, as text that looks like the picture. */
export async function colours(picture: Buffer, columns: number, rows: number, box?: Box) {
  const cut = box ? sharp(picture).extract(box) : sharp(picture);
  const { data, info } = await cut.raw().toBuffer({ resolveWithObject: true });
  const lines = [];
  for (let row = 0; row < rows; row++) {
    const y = Math.floor(((row + 0.5) * info.height) / rows);
    const line = [];
    for (let column = 0; column < columns; column++) {
      const at = (y * info.width + Math.floor(((column + 0.5) * info.width) / columns)) * 3;
      const [red, green, blue] = [...data.subarray(at, at + 3)].map(part => Number(part > 128));
      line.push(NAMES[red! * 4 + green! * 2 + blue!]);
    }
    lines.push(line.join(' '));
  }
  return lines.join('\n');
}

/** The same form for an expectation that is written with spaces to look nice. */
export const tidy = (text: string) =>
  text
    .trim()
    .split('\n')
    .map(line => line.trim().replace(/ +/g, ' '))
    .join('\n');
