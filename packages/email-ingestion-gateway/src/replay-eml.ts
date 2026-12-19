/**
 * Re-drive a captured `.eml` through the gateway webhook, signed exactly as the Cloudflare Worker
 * signs it (`HMAC-SHA256` hex over `` `${timestamp}.${rawBody}` ``, metadata in the `x-cf-*`
 * headers).
 *
 * Idempotency is keyed on the gateway's `rawMessageHash`, so replaying a genuinely lost message
 * inserts it cleanly, while replaying one that already landed returns `DUPLICATE` with the prior
 * ingest id — safe to run again.
 *
 * Real captured messages live in the git-ignored `example-docs/`, never in a committed fixture.
 *
 *   yarn workspace @accounter/email-ingestion-gateway replay:eml path/to/message.eml \
 *     [--recipient alias@example.com] [--received-at 2026-10-01T12:00:00Z] [--dry-run]
 */
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import PostalMime from 'postal-mime';

const USAGE =
  'Usage: yarn workspace @accounter/email-ingestion-gateway replay:eml <path-to-.eml> [--recipient <alias>] [--received-at <ISO-8601>] [--dry-run]';

export type ReplayOptions = {
  path: string;
  recipient?: string;
  receivedAt?: string;
  dryRun: boolean;
};

export function parseReplayArgs(argv: string[]): ReplayOptions {
  let path: string | undefined;
  let recipient: string | undefined;
  let receivedAt: string | undefined;
  let dryRun = false;

  const takeValue = (flag: string, value: string | undefined): string => {
    if (!value || value.startsWith('--')) {
      throw new Error(`${flag} requires a value\n${USAGE}`);
    }
    return value;
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--recipient') {
      recipient = takeValue(arg, argv[++index]);
    } else if (arg === '--received-at') {
      receivedAt = takeValue(arg, argv[++index]);
    } else if (arg.startsWith('--recipient=')) {
      recipient = takeValue('--recipient', arg.slice('--recipient='.length));
    } else if (arg.startsWith('--received-at=')) {
      receivedAt = takeValue('--received-at', arg.slice('--received-at='.length));
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}\n${USAGE}`);
    } else if (path) {
      throw new Error(`Unexpected extra argument: ${arg}\n${USAGE}`);
    } else {
      path = arg;
    }
  }

  if (!path) {
    throw new Error(USAGE);
  }
  return { path, recipient, receivedAt, dryRun };
}

function extractAddress(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  return /<?([^\s<>@,;"]+@[^\s<>@,;"]+)>?/.exec(trimmed)?.[1] ?? trimmed;
}

export async function resolveReplayMetadata(
  raw: Uint8Array<ArrayBuffer>,
  recipientOverride?: string,
): Promise<{ recipient: string; messageId: string | null }> {
  const email = await PostalMime.parse(raw);
  const header = (key: string) => email.headers.find(entry => entry.key === key)?.value;

  const recipient =
    recipientOverride?.trim() ||
    extractAddress(email.deliveredTo) ||
    extractAddress(header('delivered-to')) ||
    extractAddress(email.to?.[0]?.address) ||
    extractAddress(header('to'));

  if (!recipient) {
    throw new Error(
      'Could not determine the recipient from Delivered-To or To; pass --recipient <alias>',
    );
  }

  const messageId = email.messageId?.trim() || header('message-id')?.trim() || null;
  return { recipient, messageId };
}

export function resolveGatewayUrl(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.GATEWAY_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  const port = env.PORT?.trim() || '3000';
  return `http://localhost:${port}`;
}

export type ReplayRequest = {
  url: string;
  headers: Record<string, string>;
  body: Uint8Array<ArrayBuffer>;
};

export function buildReplayRequest(params: {
  raw: Uint8Array<ArrayBuffer>;
  secret: string;
  recipient: string;
  receivedAt: string;
  messageId: string | null;
  gatewayUrl: string;
  timestamp?: number;
  nonce?: string;
}): ReplayRequest {
  const { raw, secret, recipient, receivedAt, messageId, gatewayUrl } = params;
  const timestamp = params.timestamp ?? Math.floor(Date.now() / 1000);
  const nonce = params.nonce ?? randomUUID();
  const signature = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');

  return {
    url: `${gatewayUrl.replace(/\/+$/, '')}/webhook`,
    headers: {
      'Content-Type': 'message/rfc822',
      'x-cf-timestamp': String(timestamp),
      'x-cf-signature': signature,
      'x-cf-nonce': nonce,
      'x-cf-recipient': recipient,
      'x-cf-message-id': messageId ?? nonce,
      'x-cf-received-at': receivedAt,
      'x-correlation-id': nonce,
    },
    body: raw,
  };
}

export async function runReplayCli(argv: string[]): Promise<void> {
  const options = parseReplayArgs(argv);
  const raw: Uint8Array<ArrayBuffer> = new Uint8Array(await readFile(options.path));
  const { recipient, messageId } = await resolveReplayMetadata(raw, options.recipient);

  const secret = process.env.CF_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error('CF_WEBHOOK_SECRET is not set; refusing to send an unsigned request');
  }

  let receivedAt = new Date().toISOString();
  if (options.receivedAt) {
    const parsed = Date.parse(options.receivedAt);
    if (Number.isNaN(parsed)) {
      throw new Error(`--received-at is not a valid date: ${options.receivedAt}`);
    }
    receivedAt = new Date(parsed).toISOString();
  }

  const request = buildReplayRequest({
    raw,
    secret,
    recipient,
    receivedAt,
    messageId,
    gatewayUrl: resolveGatewayUrl(process.env),
  });

  if (options.dryRun) {
    console.log(`POST ${request.url}`);
    for (const [key, value] of Object.entries(request.headers)) {
      console.log(`${key}: ${value}`);
    }
    console.log(`Body: ${raw.byteLength} bytes (raw MIME)`);
    return;
  }

  const response = await fetch(request.url, {
    method: 'POST',
    headers: request.headers,
    body: request.body,
  });
  const text = await response.text();

  if (!response.ok) {
    console.error(`Gateway responded ${response.status}`);
    if (text) {
      console.error(text);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`Gateway responded ${response.status}`);
  console.log(text);
}
