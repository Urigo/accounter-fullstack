import { describe, expect, it } from 'vitest';
import { uploadIn } from '../move-files.js';

describe('the file that an address at Cloudinary is about', () => {
  const at = (path: string) => uploadIn(`https://res.cloudinary.com/${path}`);

  it('is the same for the original, a picture of it, and any version', () => {
    const file = 'example/image/a-business/invoice';
    expect(at('example/image/upload/v17/a-business/invoice.pdf')).toBe(file);
    expect(at('example/image/upload/v17/a-business/invoice.jpg')).toBe(file);
    expect(at('example/image/upload/v18/a-business/invoice.pdf?x=1')).toBe(file);
    expect(at('example/image/upload/a-business/invoice.pdf')).toBe(file);
    expect(at('example/image/upload/a_90/w_100,h_50/v17/a-business/invoice.pdf')).toBe(file);
  });

  it('is another one in another account, folder or kind', () => {
    const files = [
      at('example/image/upload/v17/invoice.pdf'),
      at('other/image/upload/v17/invoice.pdf'),
      at('example/image/upload/v17/a-business/invoice.pdf'),
      at('example/image/upload/v17/v2/invoice.pdf'),
      at('example/raw/upload/v17/invoice.pdf'),
      at('example/raw/upload/v17/invoice.xlsx'),
      at('example/video/upload/v17/invoice.pdf'),
    ];
    expect(new Set(files).size).toBe(files.length);
  });

  it('does not depend on how the name is written', () => {
    expect(at('example/raw/upload/v17/חשבונית 17.xlsx')).toBe(
      at(`example/raw/upload/v17/${encodeURIComponent('חשבונית 17')}.xlsx`),
    );
  });

  it('is none of the others when the address is about something else', () => {
    expect(at('example/image/fetch/https://example.com/a.pdf')).not.toBe(at('example/a.pdf'));
  });
});
