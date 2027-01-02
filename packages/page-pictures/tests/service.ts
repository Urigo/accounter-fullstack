// The tests run the built code, as only that has the files that a drawing process may read.
const built = (file: string) => import(new URL(`../dist/${file}`, import.meta.url).href);
export const { startPagePictures } = (await built('index.js')) as typeof import('../src/index.js');
export const { startProcess } = (await built('process.js')) as typeof import('../src/process.js');

/** Asks a running service for a page, and answers with everything that came back. */
export async function ask(
  port: number,
  file: Buffer,
  page: number | string = 1,
  more?: RequestInit,
) {
  const response = await fetch(`http://127.0.0.1:${port}/pages/${page}`, {
    method: 'POST',
    body: new Uint8Array(file),
    ...more,
  });
  const { status, headers } = response;
  const body = Buffer.from(await response.arrayBuffer());
  const isPicture = headers.get('content-type') === 'image/jpeg';
  return {
    status,
    headers,
    pages: headers.get('x-page-count'),
    error: isPicture ? undefined : (JSON.parse(body.toString()) as { error: string }).error,
    picture: isPicture ? body : undefined,
  };
}

/** Draws a page that must succeed. */
export async function draw(port: number, file: Buffer, page = 1) {
  const { status, headers, error, pages, picture } = await ask(port, file, page);
  expect({ status, error }).toEqual({ status: 200, error: undefined });
  expect(headers.get('content-length')).toBe(String(picture!.length));
  // The first number of its quantisation table tells the quality of a JPEG: 5 is 85.
  expect(picture![picture!.indexOf(Buffer.from([0xff, 0xdb])) + 5]).toBe(5);
  return { pages: Number(pages), picture: picture! };
}
