import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { apiOrigin, auth0Origin, usesOwnSessions, type BuildEnv } from './outside-origins.js';

/**
 * The security headers of the built site. They are written to `dist/_headers`, which Cloudflare
 * Pages reads, and `vite preview` sends what that file says, so that the browser tests
 * (`e2e/`) run under the same rules as the site.
 */
const HEADERS_FILE = '_headers';

/** Cloudflare Pages ignores a longer line. */
const MAX_LINE = 2000;

/**
 * Where document images are stored. The addresses the server keeps start with `http:`, which a
 * browser upgrades; a source written with `http:` stands for both.
 */
const DOCUMENT_IMAGES = 'http://res.cloudinary.com';

/** The profile pictures Auth0 hands over: Google's, or Gravatar's with initials to fall back on. */
const AUTH0_PICTURES = [
  'https://lh3.googleusercontent.com',
  'https://s.gravatar.com',
  'https://*.wp.com',
  'https://cdn.auth0.com',
];

/**
 * The hash of each script written into a page, as the policy names it. A policy that allowed inline
 * scripts as such would also allow one that an attacker got into the page.
 */
export function inlineScriptHashes(html: string): string[] {
  const hashes = new Set<string>();
  for (const [, attributes, code] of html.matchAll(/<script\b([^>]*)>(.*?)<\/script>/gis)) {
    // One with a `src` is allowed by its address, and JSON for search engines never runs.
    if (!/\bsrc\s*=|\bjson\b/i.test(attributes!)) {
      hashes.add(`'sha256-${createHash('sha256').update(code!).digest('base64')}'`);
    }
  }
  return [...hashes];
}

export function contentSecurityPolicy(
  env: BuildEnv,
  mode: string,
  scriptHashes: readonly string[],
): string {
  const api = apiOrigin(env, mode);
  // Also with Accounter's own sessions, for as long as the login people had before is still taken.
  const auth0 = auth0Origin(env);
  const pictures = auth0 && !usesOwnSessions(env) ? AUTH0_PICTURES : [];
  const directives: Record<string, readonly (string | null)[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...scriptHashes],
    // Charts, dialogs and notifications bring styles of their own.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', DOCUMENT_IMAGES, ...pictures],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", api, auth0],
    'frame-src': [auth0 ?? "'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources.filter(source => source !== null)].join(' '))
    .join('; ');
}

/** Features no page of the app uses, for itself or for anything it shows. */
const UNUSED_FEATURES = [
  'accelerometer',
  'camera',
  'display-capture',
  'geolocation',
  'gyroscope',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'usb',
];

const FIXED_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // `frame-ancestors`, for browsers that do not know it.
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': [
    ...UNUSED_FEATURES.map(feature => `${feature}=()`),
    'publickey-credentials-create=(self)',
    'publickey-credentials-get=(self)',
  ].join(', '),
};

/** `_headers` as Cloudflare Pages reads it: a path, and under it the headers of what it serves. */
export function headersFile(headers: Record<string, string>): string {
  const lines = Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`);
  const tooLong = lines.find(line => line.length > MAX_LINE);
  if (tooLong) {
    throw new Error(`Cloudflare Pages ignores a header this long: ${tooLong}`);
  }
  return ['/*', ...lines, ''].join('\n');
}

function readHeadersFile(text: string): [name: string, value: string][] {
  return [...text.matchAll(/^ +([\w-]+): (.*)$/gm)].map(([, name, value]) => [name!, value!]);
}

export function securityHeaders(env: BuildEnv = process.env): Plugin {
  let mode = 'production';
  let outDir = 'dist';
  return {
    name: 'accounter:security-headers',
    configResolved(config) {
      mode = config.mode;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    // Once every page is written, so that no other plugin can still add a script to one.
    writeBundle() {
      const hashes = readdirSync(outDir)
        .filter(name => name.endsWith('.html'))
        .flatMap(name => inlineScriptHashes(readFileSync(path.join(outDir, name), 'utf8')));
      writeFileSync(
        path.join(outDir, HEADERS_FILE),
        headersFile({
          'Content-Security-Policy': contentSecurityPolicy(env, mode, [...new Set(hashes)]),
          ...FIXED_HEADERS,
        }),
      );
    },
    configurePreviewServer(server) {
      const file = path.join(outDir, HEADERS_FILE);
      const headers = existsSync(file) ? readHeadersFile(readFileSync(file, 'utf8')) : [];
      server.middlewares.use((_request, response, next) => {
        for (const [name, value] of headers) {
          response.setHeader(name, value);
        }
        next();
      });
    },
  };
}
