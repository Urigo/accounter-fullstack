import { createHmac } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildReplayRequest,
  parseReplayArgs,
  resolveGatewayUrl,
  resolveReplayMetadata,
  runReplayCli,
} from '../replay-eml.js';

const encoder = new TextEncoder();

function rawMail(headers: string[]): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${headers.join('\r\n')}\r\n\r\nhello body\r\n`);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('replay-eml CLI arguments', () => {
  it('parses the path and optional flags', () => {
    expect(
      parseReplayArgs([
        'message.eml',
        '--recipient',
        'invoices@acme.test',
        '--received-at',
        '2026-10-01T12:00:00Z',
        '--dry-run',
      ]),
    ).toEqual({
      path: 'message.eml',
      recipient: 'invoices@acme.test',
      receivedAt: '2026-10-01T12:00:00Z',
      dryRun: true,
    });

    expect(
      parseReplayArgs(['message.eml', '--recipient=a@b.test', '--received-at=2026-10-01T12:00:00Z']),
    ).toEqual({
      path: 'message.eml',
      recipient: 'a@b.test',
      receivedAt: '2026-10-01T12:00:00Z',
      dryRun: false,
    });
  });

  it('rejects missing paths and unknown or incomplete options', () => {
    expect(() => parseReplayArgs([])).toThrow(/Usage:/);
    expect(() => parseReplayArgs(['a.eml', '--nope'])).toThrow(/Unknown option/);
    expect(() => parseReplayArgs(['a.eml', '--recipient'])).toThrow(/requires a value/);
    expect(() => parseReplayArgs(['a.eml', 'b.eml'])).toThrow(/Unexpected extra argument/);
  });
});

describe('replay-eml recipient and message id', () => {
  it('prefers Delivered-To, then To, and honours --recipient', async () => {
    const withDeliveredTo = rawMail([
      'Delivered-To: tenant+alias@example.test',
      'To: someone@example.test',
      'Message-ID: <mail-1@example.test>',
    ]);
    await expect(resolveReplayMetadata(withDeliveredTo)).resolves.toEqual({
      recipient: 'tenant+alias@example.test',
      messageId: '<mail-1@example.test>',
    });

    const onlyTo = rawMail(['To: "Display Name" <other@example.test>']);
    await expect(resolveReplayMetadata(onlyTo, 'override@example.test')).resolves.toEqual({
      recipient: 'override@example.test',
      messageId: null,
    });
    await expect(resolveReplayMetadata(onlyTo)).resolves.toEqual({
      recipient: 'other@example.test',
      messageId: null,
    });
  });

  it('fails when no recipient can be determined', async () => {
    await expect(resolveReplayMetadata(rawMail(['Subject: no addresses']))).rejects.toThrow(
      /--recipient/,
    );
  });
});

describe('replay-eml signed request', () => {
  it('matches the Worker signature and fills every x-cf-* header', () => {
    const raw = new Uint8Array([0x41, 0x0d, 0x0a, 0xff, 0x00, 0x42]);
    const timestamp = 1_700_000_000;
    const expectedSignature = createHmac('sha256', 'secret-value')
      .update(`${timestamp}.`)
      .update(raw)
      .digest('hex');

    const request = buildReplayRequest({
      raw,
      secret: 'secret-value',
      recipient: 'invoices@acme.test',
      receivedAt: '2026-10-01T12:00:00.000Z',
      messageId: '<mail-1@example.test>',
      gatewayUrl: 'http://localhost:3000/',
      timestamp,
      nonce: 'nonce-1',
    });

    expect(request.url).toBe('http://localhost:3000/webhook');
    expect(request.body).toBe(raw);
    expect(request.headers).toEqual({
      'Content-Type': 'message/rfc822',
      'x-cf-timestamp': String(timestamp),
      'x-cf-signature': expectedSignature,
      'x-cf-nonce': 'nonce-1',
      'x-cf-recipient': 'invoices@acme.test',
      'x-cf-message-id': '<mail-1@example.test>',
      'x-cf-received-at': '2026-10-01T12:00:00.000Z',
      'x-correlation-id': 'nonce-1',
    });
  });

  it('falls back to the nonce for a missing Message-ID', () => {
    const request = buildReplayRequest({
      raw: new Uint8Array([0x41]),
      secret: 'secret',
      recipient: 'invoices@acme.test',
      receivedAt: '2026-10-01T12:00:00.000Z',
      messageId: null,
      gatewayUrl: 'http://localhost:3000',
      timestamp: 1,
      nonce: 'fallback-nonce',
    });
    expect(request.headers['x-cf-message-id']).toBe('fallback-nonce');
  });

  it('uses GATEWAY_URL or localhost with PORT', () => {
    expect(resolveGatewayUrl({ GATEWAY_URL: 'https://gateway.example.test/' })).toBe(
      'https://gateway.example.test',
    );
    expect(resolveGatewayUrl({ PORT: '4567' })).toBe('http://localhost:4567');
    expect(resolveGatewayUrl({})).toBe('http://localhost:3000');
  });
});

describe('replay-eml CLI guards', () => {
  it('refuses to send unsigned and prints the request on --dry-run without fetching', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'replay-eml-'));
    const file = join(dir, 'message.eml');
    await writeFile(
      file,
      'Delivered-To: tenant@example.test\r\nMessage-ID: <m-1@example.test>\r\n\r\nbody\r\n',
    );

    const previous = process.env.CF_WEBHOOK_SECRET;
    delete process.env.CF_WEBHOOK_SECRET;
    await expect(runReplayCli([file])).rejects.toThrow(/CF_WEBHOOK_SECRET is not set/);

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    process.env.CF_WEBHOOK_SECRET = 'secret';
    try {
      await runReplayCli([file, '--dry-run', '--received-at', '2026-10-01T12:00:00Z']);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(log.mock.calls.map(args => args.join(' ')).join('\n')).toMatch(
        /POST http:\/\/localhost:3000\/webhook/,
      );
      expect(log.mock.calls.map(args => args.join(' ')).join('\n')).toMatch(
        /x-cf-recipient: tenant@example\.test/,
      );
    } finally {
      if (previous === undefined) {
        delete process.env.CF_WEBHOOK_SECRET;
      } else {
        process.env.CF_WEBHOOK_SECRET = previous;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
});
