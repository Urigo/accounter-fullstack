import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { annotated, fixture, pdf, scan, sides, SIDES } from './files.js';
import { colours, tidy } from './pictures.js';
import { ask, draw, startPagePictures } from './service.js';

const service = await startPagePictures({ port: 0 });
afterAll(service.close);

const SCALE = 1654 / 600;

/** A part of the picture, by its place on a page of 600×800 points, where y goes up. */
const part = (x: number, y: number, width: number, height: number) => ({
  left: Math.floor(x * SCALE),
  top: Math.floor((800 - y - height) * SCALE),
  width: Math.floor(width * SCALE),
  height: Math.floor(height * SCALE),
});

const picture = async (file: Buffer, page = 1) => (await draw(service.port, file, page)).picture;

it('fits a page into A4 at 200 dpi', async () => {
  const sizeOf = async (mediaBox: string, page = '') => {
    const { width, height } = await sharp(await picture(pdf({ mediaBox, page }))).metadata();
    return `${width}x${height}`;
  };
  expect(await sizeOf('0 0 595.276 841.89')).toBe('1654x2339');
  expect(await sizeOf('0 0 842 595')).toBe('1654x1169');
  expect(await sizeOf('0 0 100 100')).toBe('1654x1654');
  expect(await sizeOf('0 0 200 2000')).toBe('234x2339');
  expect(await sizeOf('0 0 600 800', '/CropBox [100 100 300 200]')).toBe('1654x827');
});

it('turns a page the way it says', async () => {
  const content = '1 0 0 rg 0 0 300 400 re f 0 0 1 rg 300 400 300 400 re f';
  expect(await colours(await picture(pdf({ content })), 2, 2)).toBe('white blue\nred white');
  const turned = await picture(pdf({ content, page: '/Rotate 90' }));
  expect(await colours(turned, 2, 2)).toBe('red white\nwhite blue');
});

describe('scans', () => {
  const grey = () => sides().greyscale().threshold(200).toColourspace('b-w');
  const jpeg = { quality: 95 };
  const BLACK = SIDES.replaceAll(/red|blue|green/g, 'black');

  it.each([
    [
      'a JPEG',
      '/Filter /DCTDecode /ColorSpace /DeviceRGB',
      () => sides().jpeg(jpeg).toBuffer(),
      SIDES,
    ],
    [
      'a grey JPEG',
      '/Filter /DCTDecode /ColorSpace /DeviceGray',
      () => grey().jpeg(jpeg).toBuffer(),
      BLACK,
    ],
    ['JPEG 2000', '/Filter /JPXDecode', () => fixture('sides.jp2'), SIDES],
  ])('draws %s', async (_, dict, data, expected) => {
    const drawn = await picture(scan(`/BitsPerComponent 8 ${dict}`, await data()));
    expect(await colours(drawn, 6, 4, part(0, 0, 600, 400))).toBe(tidy(expected));
    expect(await colours(drawn, 1, 1, part(0, 400, 600, 400))).toBe('white');
  });

  const fax =
    '/Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 120 /Rows 80 /BlackIs1 true >>';
  it.each([
    ['JBIG2', '/ColorSpace /DeviceGray /Filter /JBIG2Decode', 'sides.jb2'],
    ['JBIG2 as a mask', '/ImageMask true /Filter /JBIG2Decode', 'sides.jb2'],
    ['a fax (CCITT)', `/ColorSpace /DeviceGray ${fax}`, 'sides.g4'],
    ['a fax as a mask', `/ImageMask true ${fax}`, 'sides.g4'],
  ])('draws %s', async (_, dict, file) => {
    const drawn = await picture(scan(`/BitsPerComponent 1 ${dict}`, fixture(file)));
    expect(await colours(drawn, 6, 4, part(0, 0, 600, 400))).toBe(tidy(BLACK));
  });

  // Browsers, and so pdf.js, treat images with a side of more than 32768 pixels in another way.
  it('draws a very long image', async () => {
    const long = sides().resize(40_000, 80, { fit: 'fill', kernel: 'nearest' });
    const data = deflateSync(await long.raw().toBuffer());
    const dict = '/BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /FlateDecode';
    const drawn = await picture(scan(dict, data, [], 40_000));
    expect(await colours(drawn, 6, 4, part(0, 0, 600, 400))).toBe(tidy(SIDES));
  });

  it('draws an image with a transparent part', async () => {
    const mask = {
      dict: '/Subtype /Image /Width 2 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray',
      data: Buffer.from([255, 0]),
    };
    const dict = '/BitsPerComponent 8 /ColorSpace /DeviceRGB /SMask 6 0 R';
    const drawn = await picture(scan(dict, await sides().raw().toBuffer(), [mask]));
    expect(await colours(drawn, 6, 1, part(0, 0, 600, 400))).toBe(
      'red white white white white white',
    );
  });

  // pdf.js leaves out what it cannot read. An empty page would be kept instead of the scan.
  it('has no picture of a page that lost its scan', async () => {
    const dict = '/BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode';
    const broken = scan(dict, Buffer.from('not a JPEG'));
    expect(await ask(service.port, broken)).toMatchObject({ status: 422, error: 'DAMAGED' });
    const empty = await picture(pdf({}));
    expect(await colours(empty, 1, 1)).toBe('white');
  });
});

describe('colours', () => {
  it('uses the colour profile of the file', async () => {
    const withProfile = await sides().withIccProfile('srgb').png().toBuffer();
    const { icc } = await sharp(withProfile).metadata();
    // With red and blue exchanged in the profile, red shows whether it is used.
    const [red, blue] = [icc!.indexOf('rXYZ', 128), icc!.indexOf('bXYZ', 128)];
    icc!.write('bXYZ', red);
    icc!.write('rXYZ', blue);
    const file = pdf({
      content: '/P cs 1 0 0 sc 0 0 600 800 re f',
      resources: '/ColorSpace << /P [/ICCBased 5 0 R] >>',
      more: [{ dict: '/N 3', data: icc! }],
    });
    expect(await colours(await picture(file), 1, 1)).toBe('blue');
  });

  it('draws the black of a printer as dark as a browser does', async () => {
    const drawn = await picture(pdf({ content: '0 0 0 1 k 0 0 600 800 re f' }));
    const { channels } = await sharp(drawn).stats();
    channels.forEach(({ mean }) => expect(mean).toBeLessThan(40)); // 44 to 53 without the profile
  });
});

describe('forms and annotations', () => {
  const form = (colour: string, size: string) => ({
    dict: `/Type /XObject /Subtype /Form /BBox [0 0 ${size}]`,
    data: `${colour} rg 0 0 ${size} re f`,
  });

  it('draws stamps, signatures and highlights, but nothing hidden', async () => {
    const drawn = await picture(
      annotated(
        [
          '/Subtype /Stamp /F 4 /Rect [0 700 100 800] /AP << /N 5 0 R >>',
          '/Subtype /Widget /FT /Sig /T (sig) /F 132 /Rect [100 700 200 800] /AP << /N 6 0 R >>',
          '/Subtype /Highlight /F 4 /C [1 1 0] /Rect [200 700 300 800] /QuadPoints [200 800 300 800 200 700 300 700]',
          '/Subtype /Stamp /F 2 /Rect [300 700 400 800] /AP << /N 5 0 R >>',
        ],
        [form('1 0 0', '100 100'), form('0 0 1', '100 100')],
      ),
    );
    expect(await colours(drawn, 6, 1, part(0, 700, 600, 100))).toBe(
      'red blue yellow white white white',
    );
  });

  it('checks only the boxes that are checked', async () => {
    const box = (x: number, state: string) =>
      `/Subtype /Widget /FT /Btn /T (b${x}) /F 4 /V /${state} /AS /${state}
       /Rect [${x} 700 ${x + 100} 800] /AP << /N << /Yes 5 0 R >> >>`;
    const drawn = await picture(
      annotated([box(0, 'Yes'), box(100, 'Off')], [form('1 0 0', '100 100')]),
    );
    expect(await colours(drawn, 3, 1, part(0, 700, 300, 100))).toBe('red white white');
  });
});
