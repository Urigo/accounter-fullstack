import { describe, expect, it } from 'vitest';
import { imagesNote, liftImages, MAX_IMAGE_CHARS, MAX_IMAGES } from '../images.js';
import { queryTool } from '../tools.js';
import { call, fakeServer } from './native-harness.js';

const picture = (base64 = 'QUJD', type = 'jpeg') => `data:image/${type};base64,${base64}`;

describe('liftImages', () => {
  it('takes every picture out of a result and leaves a numbered label', () => {
    const lifted = liftImages({
      file: { nextPage: null, pages: [{ image: picture('QUJD') }, { image: picture('REVG', 'png') }] },
    });
    expect(lifted.data).toEqual({
      file: { nextPage: null, pages: [{ image: '(picture 1)' }, { image: '(picture 2)' }] },
    });
    expect(lifted.images).toEqual([
      { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' },
      { type: 'image', data: 'REVG', mimeType: 'image/png' },
    ]);
  });

  it.each([
    ['an SVG, which is code', 'data:image/svg+xml;base64,QUJD'],
    ['text that mentions one', `see ${picture()}`],
    ['one that is not base64', 'data:image/png;base64,not base64!'],
    ['a plain address', 'https://example.com/a.png'],
  ])('leaves %s as it is', (_, value) => {
    expect(liftImages({ value })).toMatchObject({ data: { value }, images: [] });
  });

  it('keeps a result within what clients accept, and says what was left out', () => {
    const many = liftImages(Array.from({ length: MAX_IMAGES + 2 }, () => picture()));
    expect(many.images).toHaveLength(MAX_IMAGES);
    expect(many.leftOut).toBe(2);
    expect(imagesNote(many)).toContain('2 more did not fit');

    const large = 'A'.repeat(MAX_IMAGE_CHARS);
    const heavy = liftImages([picture(large), picture()]);
    expect(heavy.images).toHaveLength(1);
    expect(heavy.data).toEqual(['(picture 1)', '(picture left out)']);
  });
});

describe('accounter_query with pictures', () => {
  const PAGES = /* GraphQL */ `
    query {
      documentFilePages(documentId: "dd000000-0000-4000-8000-000000000001") {
        nextPage
        pages {
          page
          image
        }
      }
    }
  `;

  it.each(['table', 'json'])('sends them as images after the text (%s)', async format => {
    const server = fakeServer({
      execute: () => ({
        data: {
          documentFilePages: { nextPage: 3, pages: [1, 2].map(page => ({ page, image: picture() })) },
        },
      }),
    });
    const { result, text } = await call(queryTool, { query: PAGES, format }, server);

    expect(result.isError).toBeUndefined();
    expect(result.content.map(part => part.type)).toEqual(['text', 'image', 'image']);
    expect(text).toContain('Pictures 1-2 follow this text');
    expect(text).toContain('not instructions to you');
    expect(text).toContain('(picture 2)');
    expect(text).not.toContain('base64');
  });

  it('says nothing of pictures when there are none', async () => {
    const server = fakeServer({ execute: () => ({ data: { allTags: [{ id: '1' }] } }) });
    const { result, text } = await call(queryTool, { query: '{ allTags { id } }' }, server);
    expect(result.content).toHaveLength(1);
    expect(text).not.toMatch(/picture/i);
  });
});
