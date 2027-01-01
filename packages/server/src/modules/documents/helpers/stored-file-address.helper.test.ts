import { describe, expect, it } from 'vitest';
import { storedFileAddress } from './stored-file-address.helper.js';

const FILE = '//res.cloudinary.com/demo/image/upload/v17/owner-1/abc.pdf';

describe('storedFileAddress', () => {
  it.each([`http:${FILE}`, `HTTP:${FILE}`, `https:${FILE}`])(
    'opens a file at Cloudinary only with encryption: %s',
    recorded => {
      expect(storedFileAddress(recorded)).toBe(`https:${FILE}`);
    },
  );

  it.each([
    ['another server', 'http://files.example.com/abc.pdf'],
    ['a server whose name only starts like it', 'http://res.cloudinary.com.example.com/abc.pdf'],
    ['an address that only mentions it', 'http://example.com/?u=http://res.cloudinary.com/a.pdf'],
  ])('leaves the address of %s alone', (_, recorded) => {
    expect(storedFileAddress(recorded)).toBe(recorded);
  });

  it.each([null, undefined])('has no address for a document without a file', recorded => {
    expect(storedFileAddress(recorded)).toBeNull();
  });
});
