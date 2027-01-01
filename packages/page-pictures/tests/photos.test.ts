import sharp from 'sharp';
import { fixture, plain, sides, SIDES } from './files.js';
import { colours, tidy } from './pictures.js';
import { ask, draw, startPagePictures } from './service.js';

const service = await startPagePictures({ port: 0 });
afterAll(service.close);

const size = async (picture: Buffer) => {
  const { format, width, height } = await sharp(picture).metadata();
  return `${format} ${width}x${height}`;
};

it.each(['jpeg', 'png', 'gif', 'webp', 'avif', 'tiff'] as const)('draws %s', async format => {
  const file = await sides().toFormat(format, { quality: 95 }).toBuffer();
  const { pages, picture } = await draw(service.port, file);
  expect(pages).toBe(1);
  expect(await size(picture)).toBe('jpeg 120x80'); // a small photo stays small
  expect(await colours(picture, 6, 4)).toBe(tidy(SIDES));
});

const TURNED = `
  red   red   red   red
  white white white blue
  white white white blue
  white white white white
  white white white white
  green green green green`;

it('draws HEIC, turned as the file says', async () => {
  const { pages, picture } = await draw(service.port, fixture('turned.heic'));
  expect(pages).toBe(1);
  expect(await size(picture)).toBe('jpeg 80x120');
  expect(await colours(picture, 4, 6)).toBe(tidy(TURNED));
});

it('draws HEIC that consists of tiles, as phones write it', async () => {
  const file = fixture('tiles.heic');
  const { picture } = await draw(service.port, file);
  expect(await size(picture)).toBe('jpeg 1200x800');
  expect(await colours(picture, 6, 4)).toBe(tidy(SIDES));
  // Without its last bytes only one tile is lost. The decoder would make that one green.
  const answer = await ask(service.port, file.subarray(0, -20));
  expect(answer).toMatchObject({ status: 422, error: 'DAMAGED' });
});

it('turns a photo the way its EXIF orientation says', async () => {
  const file = await sides().jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
  const { picture } = await draw(service.port, file);
  expect(await size(picture)).toBe('jpeg 80x120');
  expect(await colours(picture, 4, 6)).toBe(tidy(TURNED));
});

it.each([
  [5000, 2000, 'jpeg 1654x662'],
  [2000, 5000, 'jpeg 936x2339'],
])('makes a photo of %i×%i smaller', async (width, height, expected) => {
  const { picture } = await draw(service.port, await plain(width, height, 'red').png().toBuffer());
  expect(await size(picture)).toBe(expected);
  expect(await colours(picture, 2, 2)).toBe('red red\nred red');
});

it('draws each image in a TIFF as a page', async () => {
  const images = ['red', 'lime', 'blue'].map(colour => plain(60, 40, colour).png().toBuffer());
  const file = await sharp(await Promise.all(images), { join: { animated: true } })
    .tiff()
    .toBuffer();
  const drawn = [];
  for (const page of [1, 2, 3]) {
    const { pages, picture } = await draw(service.port, file, page);
    drawn.push(`${await colours(picture, 1, 1)} of ${pages}`);
  }
  expect(drawn).toEqual(['red of 3', 'green of 3', 'blue of 3']);
});

it('shows only the first image of an animation', async () => {
  const images = ['red', 'blue'].map(colour => plain(60, 40, colour).png().toBuffer());
  const file = await sharp(await Promise.all(images), { join: { animated: true } })
    .gif()
    .toBuffer();
  const { pages, picture } = await draw(service.port, file);
  expect(pages).toBe(1);
  expect(await size(picture)).toBe('jpeg 60x40');
  expect(await colours(picture, 1, 1)).toBe('red');
});

it('puts a transparent picture on white', async () => {
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  const file = await sides().extend({ right: 120, background: clear }).png().toBuffer();
  const { picture } = await draw(service.port, file);
  expect(await colours(picture, 2, 1, { left: 120, top: 0, width: 120, height: 80 })).toBe(
    'white white',
  );
});
