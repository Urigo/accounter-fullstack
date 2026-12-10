import { describe, expect, it } from 'vitest';
import { getLinkFromBody, isBlockedHost, isBlockedIp } from '../link-fetcher.js';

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
