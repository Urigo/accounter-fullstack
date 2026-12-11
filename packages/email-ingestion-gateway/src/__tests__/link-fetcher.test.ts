import { describe, expect, it, vi } from 'vitest';
import {
  findDocumentLink,
  getLinkFromBody,
  isBlockedHost,
  isBlockedIp,
  isDocumentTrackerLink,
  matchesInternalLink,
  MAX_TRACKER_LINKS,
} from '../link-fetcher.js';

describe('getLinkFromBody', () => {
  it('returns the first href matching the configured host + path prefix', () => {
    const body =
      '<a href="https://vendor.com/other">x</a> <a href="https://vendor.com/invoices/123">y</a>';
    expect(getLinkFromBody(body, 'https://vendor.com/invoices')).toBe(
      'https://vendor.com/invoices/123',
    );
  });

  it('matches an exact path', () => {
    const body = '<a href="https://vendor.com/download">d</a>';
    expect(getLinkFromBody(body, 'https://vendor.com/download')).toBe(
      'https://vendor.com/download',
    );
  });

  it('returns null when no href matches the host', () => {
    const body = '<a href="https://evil.com/invoices/1">x</a>';
    expect(getLinkFromBody(body, 'https://vendor.com/invoices')).toBeNull();
  });

  it('does not match a different path that merely shares a prefix string', () => {
    const body = '<a href="https://vendor.com/invoices-evil/1">x</a>';
    expect(getLinkFromBody(body, 'https://vendor.com/invoices')).toBeNull();
  });

  it('returns null for an invalid configured URL', () => {
    expect(getLinkFromBody('<a href="https://vendor.com/x">x</a>', 'not a url')).toBeNull();
  });

  it('returns null when the body has no links', () => {
    expect(getLinkFromBody('no links here', 'https://vendor.com/x')).toBeNull();
  });
});

describe('isBlockedHost (SSRF defense)', () => {
  it('blocks loopback hosts', () => {
    expect(isBlockedHost('localhost')).toBe(true);
    expect(isBlockedHost('127.0.0.1')).toBe(true);
    expect(isBlockedHost('::1')).toBe(true);
  });

  it('blocks private IPv4 ranges', () => {
    expect(isBlockedHost('10.0.0.5')).toBe(true);
    expect(isBlockedHost('192.168.1.1')).toBe(true);
    expect(isBlockedHost('172.16.0.1')).toBe(true);
    expect(isBlockedHost('172.31.255.255')).toBe(true);
    expect(isBlockedHost('169.254.1.1')).toBe(true);
  });

  it('blocks .local / .internal / .localhost suffixes', () => {
    expect(isBlockedHost('foo.internal')).toBe(true);
    expect(isBlockedHost('printer.local')).toBe(true);
    expect(isBlockedHost('api.localhost')).toBe(true);
  });

  it('allows public hosts and public IPs', () => {
    expect(isBlockedHost('vendor.com')).toBe(false);
    expect(isBlockedHost('8.8.8.8')).toBe(false);
    expect(isBlockedHost('172.32.0.1')).toBe(false); // outside the 172.16–31 private range
  });
});

describe('isBlockedIp (resolved-address check)', () => {
  it('blocks private / loopback / link-local IPv4 and IPv6', () => {
    expect(isBlockedIp('127.0.0.1')).toBe(true);
    expect(isBlockedIp('10.1.2.3')).toBe(true);
    expect(isBlockedIp('169.254.169.254')).toBe(true); // cloud metadata endpoint
    expect(isBlockedIp('::1')).toBe(true);
    expect(isBlockedIp('fd00::1')).toBe(true);
  });

  it('blocks IPv4-mapped IPv6 forms of private addresses', () => {
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('::ffff:10.0.0.1')).toBe(true);
  });

  it('allows public addresses', () => {
    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('::ffff:8.8.8.8')).toBe(false);
  });
});

describe('fetchInternalLink (status for the email log)', () => {
  it('reports INVALID_URL for a pattern that is not a URL', async () => {
    const { fetchInternalLink } = await import('../link-fetcher.js');
    await expect(fetchInternalLink('<a href="https://x.example/a">x</a>', 'not a url')).resolves
      .toEqual({ documents: [], status: 'INVALID_URL' });
  });

  it('reports NOT_FOUND when no link in the body matches the pattern', async () => {
    const { fetchInternalLink } = await import('../link-fetcher.js');
    const body = '<a href="https://vendor.example/new/doc/1">Download</a>';
    await expect(fetchInternalLink(body, 'https://vendor.example/old/doc')).resolves.toEqual({
      documents: [],
      status: 'NOT_FOUND',
    });
  });

  it('reports BLOCKED for a matching link on a local host, without fetching it', async () => {
    const { fetchInternalLink } = await import('../link-fetcher.js');
    const body = '<a href="http://localhost/doc/1">Download</a>';
    await expect(fetchInternalLink(body, 'http://localhost/doc')).resolves.toEqual({
      documents: [],
      status: 'BLOCKED',
    });
  });
});

describe('matchesInternalLink', () => {
  it('matches the same host on the configured path or under it', () => {
    expect(matchesInternalLink('https://vendor.com/api/v1/x?d=1', 'https://vendor.com/api/')).toBe(
      true,
    );
    expect(matchesInternalLink('https://vendor.com/api', 'https://vendor.com/api')).toBe(true);
  });

  it('rejects another host, a sibling path, or an invalid URL', () => {
    expect(matchesInternalLink('https://evil.com/api/x', 'https://vendor.com/api/')).toBe(false);
    expect(matchesInternalLink('https://vendor.com/apix', 'https://vendor.com/api')).toBe(false);
    expect(matchesInternalLink('not a url', 'https://vendor.com/api')).toBe(false);
  });
});

describe('isDocumentTrackerLink', () => {
  it("recognizes Morning's tracking links only", () => {
    expect(isDocumentTrackerLink('https://api.morning.co/communication/t/abc.0.xyz')).toBe(true);
    expect(isDocumentTrackerLink('https://api.morning.co/other/abc')).toBe(false);
    expect(isDocumentTrackerLink('https://evil.morning.co.example/communication/t/a')).toBe(false);
  });

  it('pins the exact origin: no other scheme or port', () => {
    expect(isDocumentTrackerLink('http://api.morning.co/communication/t/abc')).toBe(false);
    expect(isDocumentTrackerLink('https://api.morning.co:6379/communication/t/abc')).toBe(false);
  });
});

describe('findDocumentLink', () => {
  const GREEN_INVOICE = 'https://www.greeninvoice.co.il/api/';
  const TARGET = 'https://www.greeninvoice.co.il/api/v1/documents/download?d=TOKEN';
  const TRACKER_0 = 'https://api.morning.co/communication/t/doc.0.sig';
  const TRACKER_1 = 'https://api.morning.co/communication/t/doc.1.sig';
  const fetchable = async () => true;

  it('returns a directly matching link without resolving any tracker', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    const body = `<a href="${TRACKER_0}">x</a> <a href="${TARGET}">y</a>`;
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBe(TARGET);
    expect(resolveRedirect).not.toHaveBeenCalled();
  });

  it('follows a Morning tracking link to a target on the configured link', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    const body = `<a href="${TRACKER_0}">להורדת המסמך</a>`;
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBe(TARGET);
    expect(resolveRedirect).toHaveBeenCalledWith(new URL(TRACKER_0));
  });

  it('ignores a tracker whose target is not on the configured link', async () => {
    const resolveRedirect = vi.fn(async () => 'https://evil.com/api/v1/documents/download');
    const body = `<a href="${TRACKER_0}">x</a>`;
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBeNull();
  });

  it('tries the next tracker when one does not redirect, and each tracker once', async () => {
    const resolveRedirect = vi.fn(async (url: URL) =>
      url.toString() === TRACKER_1 ? TARGET : null,
    );
    const body = `<a href="${TRACKER_0}">a</a><a href="${TRACKER_0}">b</a><a href="${TRACKER_1}">c</a>`;
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBe(TARGET);
    expect(resolveRedirect).toHaveBeenCalledTimes(2);
  });

  it('never asks a link that is not a known tracker for its redirect', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    const body = '<a href="https://evil.com/communication/t/doc">x</a>';
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBeNull();
    expect(resolveRedirect).not.toHaveBeenCalled();
  });

  it('skips a tracker that is not fetchable', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    const body = `<a href="${TRACKER_0}">x</a>`;
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: async () => false }),
    ).resolves.toBeNull();
    expect(resolveRedirect).not.toHaveBeenCalled();
  });

  it('does not ask a tracker for a configured link its redirect cannot reach', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    const body = `<a href="${TRACKER_0}">x</a>`;
    await expect(
      findDocumentLink(body, 'https://portal.other-vendor.com/invoices/', {
        resolveRedirect,
        isFetchable: fetchable,
      }),
    ).resolves.toBeNull();
    expect(resolveRedirect).not.toHaveBeenCalled();
  });

  it(`asks at most ${MAX_TRACKER_LINKS} trackers per email`, async () => {
    const resolveRedirect = vi.fn(async () => null);
    const body = Array.from(
      { length: MAX_TRACKER_LINKS + 5 },
      (_, i) => `<a href="https://api.morning.co/communication/t/doc.${i}.sig">${i}</a>`,
    ).join('');
    await expect(
      findDocumentLink(body, GREEN_INVOICE, { resolveRedirect, isFetchable: fetchable }),
    ).resolves.toBeNull();
    expect(resolveRedirect).toHaveBeenCalledTimes(MAX_TRACKER_LINKS);
  });

  it('returns null for an invalid configured link', async () => {
    const resolveRedirect = vi.fn(async () => TARGET);
    await expect(
      findDocumentLink(`<a href="${TRACKER_0}">x</a>`, 'not a url', {
        resolveRedirect,
        isFetchable: fetchable,
      }),
    ).resolves.toBeNull();
    expect(resolveRedirect).not.toHaveBeenCalled();
  });
});
