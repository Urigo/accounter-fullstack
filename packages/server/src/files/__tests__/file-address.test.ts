import { describe, expect, it } from 'vitest';
import { FileLinks, pathOf, readPath, type FileLink } from '../file-address.js';

const FILE = '0197f0a0-1111-7000-8000-000000000001';
const OTHER_FILE = '0197f0a0-1111-7000-8000-000000000002';

describe('the address of a file', () => {
  it.each([
    [{ fileId: FILE, page: null }, `/files/${FILE}`],
    [{ fileId: FILE, page: 1 }, `/files/${FILE}/pages/1`],
    [{ fileId: FILE, page: 120 }, `/files/${FILE}/pages/120`],
  ])('reads what it writes: %j', (address, path) => {
    expect(pathOf(address)).toBe(path);
    expect(readPath(path)).toEqual(address);
  });

  it('knows a file by its id, however that is written', () => {
    expect(readPath(`/files/${FILE.toUpperCase()}`)).toEqual({ fileId: FILE, page: null });
  });

  it.each([
    '/files',
    '/files/',
    '/files/1',
    `/files/${FILE}/`,
    `/files/${FILE}.pdf`,
    `/files/${FILE}/pages`,
    `/files/${FILE}/pages/0`,
    `/files/${FILE}/pages/01`,
    `/files/${FILE}/pages/-1`,
    `/files/${FILE}/pages/99999`,
    `/files/${FILE}/pages/1/2`,
    `/other/files/${FILE}`,
  ])('is nothing else: %s', path => {
    expect(readPath(path)).toBeNull();
  });
});

describe('a link that opens a file without signing in', () => {
  const links = new FileLinks('the key of this server');
  const NOW = Date.parse('2027-01-01T12:00:00Z');
  const link: FileLink = {
    fileId: FILE,
    businessId: '0197f0a0-2222-7000-8000-000000000001',
    userId: '0197f0a0-3333-7000-8000-000000000001',
    expiresAt: new Date('2027-01-01T12:10:00Z'),
  };
  const token = links.tokenOf(link);

  it('says for whom it was made and until when it works', () => {
    expect(links.read(token, FILE, NOW)).toEqual(link);
  });

  it('opens that file however its id is written', () => {
    expect(links.read(token, FILE.toUpperCase(), NOW)).toMatchObject({ userId: link.userId });
  });

  it('can be put in an address as it is', () => {
    expect(encodeURIComponent(token)).toBe(token);
  });

  it('stops working on time', () => {
    const end = link.expiresAt.getTime();
    expect(links.read(token, FILE, end - 1)).not.toBeNull();
    expect(links.read(token, FILE, end)).toBeNull();
  });

  it('opens no other file', () => {
    expect(links.read(token, OTHER_FILE, NOW)).toBeNull();
  });

  it('is made for one purpose: a link that opens a file does not take one', () => {
    const uploads = new FileLinks('the key of this server', 'upload');
    expect(uploads.read(token, FILE, NOW)).toBeNull();
    const upload = { ...link, contentType: 'application/pdf' };
    expect(links.read(uploads.tokenOf(upload), FILE, NOW)).toBeNull();
    expect(uploads.read(uploads.tokenOf(upload), FILE, NOW)).toEqual(upload);
  });

  it('is of no use at a server with another key', () => {
    expect(new FileLinks('another key').read(token, FILE, NOW)).toBeNull();
  });

  it('cannot be made to last longer, or to open the file of another business', () => {
    const [claims, signature] = token.split('.');
    const [expires, businessId, userId] = JSON.parse(
      Buffer.from(claims!, 'base64url').toString(),
    ) as [number, string, string];
    const signed = (changed: unknown[]) =>
      `${Buffer.from(JSON.stringify(changed)).toString('base64url')}.${signature}`;
    expect(links.read(signed([expires, businessId, userId]), FILE, NOW)).toEqual(link);
    expect(links.read(signed([expires + 3600, businessId, userId]), FILE, NOW)).toBeNull();
    expect(links.read(signed([expires, userId, userId]), FILE, NOW)).toBeNull();
  });

  it.each(['', '.', 'a.b', 'nothing', `${token}.`, `${token}.more`, token.slice(0, -1), ` ${token}`])(
    'is not anything that somebody makes up: %j',
    made => {
      expect(links.read(made, FILE, NOW)).toBeNull();
    },
  );
});
