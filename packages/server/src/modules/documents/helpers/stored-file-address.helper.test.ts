import { describe, expect, it } from 'vitest';
import { addressToRecord, isElsewhere, storedFileAddress } from './stored-file-address.helper.js';

const FILE = '//res.cloudinary.com/demo/image/upload/v17/owner-1/abc.pdf';
const ELSEWHERE = [
  ['another server', 'http://files.example.com/abc.pdf'],
  ['a server whose name only starts like it', 'http://res.cloudinary.com.example.com/abc.pdf'],
  ['an address that only mentions it', 'http://example.com/?u=http://res.cloudinary.com/a.pdf'],
];

describe('storedFileAddress', () => {
  it.each([`http:${FILE}`, `HTTP:${FILE}`, `https:${FILE}`])(
    'opens a file at Cloudinary only with encryption: %s',
    recorded => {
      expect(storedFileAddress(recorded)).toBe(`https:${FILE}`);
      expect(isElsewhere(recorded)).toBe(false);
    },
  );

  it.each(ELSEWHERE)('leaves the address of %s alone', (_, recorded) => {
    expect(storedFileAddress(recorded)).toBe(recorded);
    expect(isElsewhere(recorded)).toBe(true);
  });

  it('has no address for a document without a file', () => {
    expect(storedFileAddress(null)).toBeNull();
    expect(storedFileAddress(undefined)).toBeNull();
    expect(isElsewhere(null)).toBe(false);
  });
});

describe('addressToRecord', () => {
  const fileId = '0197f0a0-1111-7000-8000-000000000001';
  const TYPED = 'https://files.example.com/other.pdf';

  it.each([null, undefined])('changes nothing when no address is given: %s', given => {
    expect(addressToRecord(given, { fileId, recorded: `http:${FILE}` })).toBeNull();
    expect(addressToRecord(given, { fileId: null, recorded: TYPED })).toBeNull();
  });

  it('records any address for a document that has no file of ours', () => {
    expect(addressToRecord(new URL(TYPED), { fileId: null, recorded: null })).toBe(TYPED);
    expect(addressToRecord(TYPED, { fileId: null, recorded: `https:${FILE}` })).toBe(TYPED);
  });

  it.each([
    ['at this server', `https://api.example.com/files/${fileId}`],
    ['of its first page', `https://api.example.com/files/${fileId}/pages/1`],
    ['with a link that expires', `http://localhost:4000/files/${fileId}?link=abc`],
    ['as it was recorded', `http:${FILE}`],
    ['as it was shown before', `https:${FILE}`],
  ])('takes the address of its own file %s for no change', (_, given) => {
    expect(addressToRecord(new URL(given), { fileId, recorded: `http:${FILE}` })).toBeNull();
  });

  it('takes the address at the invoicing provider for no change', () => {
    expect(addressToRecord(TYPED, { fileId, recorded: TYPED })).toBeNull();
  });

  it('takes the recorded address of a document without a file of ours for no change', () => {
    expect(addressToRecord(`https:${FILE}`, { fileId: null, recorded: `http:${FILE}` })).toBeNull();
  });

  it('changes a link that is shown beside our file to another one', () => {
    const other = 'https://files.example.com/another.pdf';
    expect(addressToRecord(other, { fileId, recorded: TYPED })).toBe(other);
  });

  it.each([
    TYPED,
    'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000002',
    'https://res.cloudinary.com/demo/image/upload/v18/owner-1/other.pdf',
    'not an address',
  ])('puts no other address in the place of a file of ours: %s', given => {
    expect(() => addressToRecord(given, { fileId, recorded: `http:${FILE}` })).toThrow(
      /^This document has its own file in Accounter, which a link cannot replace\./,
    );
  });
});
