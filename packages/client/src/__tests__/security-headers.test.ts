import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PreviewServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loaderScript } from '../../hebrew-dictionary.js';
import { preloadScript } from '../../preload-route-chunks.js';
import {
  contentSecurityPolicy,
  headersFile,
  inlineScriptHashes,
  securityHeaders,
} from '../../security-headers.js';

const SESSIONS = { GRAPHQL_URL: 'https://api.example.test/graphql', AUTH_SESSIONS: '1' };
const AUTH0 = { GRAPHQL_URL: SESSIONS.GRAPHQL_URL, AUTH0_DOMAIN: 'tenant.auth0.example' };

/** The app's page, with the scripts that the build's plugins write into it. */
function appPage(): string {
  const page = readFileSync(path.resolve(import.meta.dirname, '../../index.html'), 'utf8');
  const written = [
    loaderScript('/assets/he-1a2b3c4d.js'),
    preloadScript(
      { '/charges': ['/assets/a.js'], '/businesses/:businessId': ['/assets/b.js'] },
      { except: ['/', '/login'], files: ['/assets/c.js'] },
    ),
  ];
  const tags = written.map(code => `<script>${code}</script>`).join('');
  return page.replace('</head>', `${tags}</head>`);
}

/** Every script a browser would run from the page itself, as a browser reads the page. */
function inlineScripts(html: string): string[] {
  const scripts = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('script');
  return [...scripts]
    .filter(script => !script.src && script.type !== 'application/ld+json')
    .map(script => script.textContent);
}

const hashOf = (code: string): string =>
  `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

/** The sources one directive of a policy names. */
function sourcesOf(policy: string, directive: string): string[] {
  const found = policy.split('; ').find(part => part.startsWith(`${directive} `));
  return found?.split(' ').slice(1) ?? [];
}

type Middleware = (request: unknown, response: unknown, next: () => void) => void;

const builds: string[] = [];

/** The plugin over a finished build of these pages. */
function build(pages: Record<string, string>, env: Record<string, string>) {
  const outDir = mkdtempSync(path.join(tmpdir(), 'accounter-headers-'));
  builds.push(outDir);
  for (const [name, html] of Object.entries(pages)) {
    writeFileSync(path.join(outDir, name), html);
  }
  const plugin = securityHeaders(env);
  (plugin.configResolved as (config: object) => void)({
    mode: 'production',
    root: outDir,
    build: { outDir: '.' },
  });
  return { plugin, write: plugin.writeBundle as () => void, outDir };
}

afterEach(() => {
  for (const outDir of builds.splice(0)) {
    rmSync(outDir, { recursive: true });
  }
});

describe('inlineScriptHashes', () => {
  it("names every script in the app's page, so that none is stopped", () => {
    const page = appPage();
    const scripts = inlineScripts(page);

    // The theme, the Hebrew dictionary and the screens' chunks.
    expect(scripts).toHaveLength(3);
    expect(inlineScriptHashes(page)).toEqual(scripts.map(hashOf));
  });

  it('leaves out scripts with an address, and data that is not run', () => {
    expect(
      inlineScriptHashes(
        '<script type="module" src="/a.js"></script><script type="application/ld+json">{}</script>',
      ),
    ).toEqual([]);
  });

  it('takes a script as it is written, line breaks included', () => {
    expect(inlineScriptHashes('<script nomodule>\n  a();\n</script>')).toEqual([
      hashOf('\n  a();\n'),
    ]);
  });
});

describe('contentSecurityPolicy', () => {
  it('runs only the scripts of this site and the ones named by their hash', () => {
    const policy = contentSecurityPolicy(SESSIONS, 'production', ["'sha256-abc'"]);

    expect(sourcesOf(policy, 'script-src')).toEqual(["'self'", "'sha256-abc'"]);
    expect(sourcesOf(policy, 'object-src')).toEqual(["'none'"]);
    expect(sourcesOf(policy, 'frame-ancestors')).toEqual(["'none'"]);
  });

  it("talks to the API alone with Accounter's own sessions", () => {
    const policy = contentSecurityPolicy(SESSIONS, 'production', []);

    expect(sourcesOf(policy, 'connect-src')).toEqual(["'self'", 'https://api.example.test']);
    expect(sourcesOf(policy, 'frame-src')).toEqual(["'none'"]);
  });

  it('also talks to Auth0 while a build with sessions still takes its logins', () => {
    const policy = contentSecurityPolicy({ ...SESSIONS, ...AUTH0 }, 'production', []);

    expect(sourcesOf(policy, 'connect-src')).toContain('https://tenant.auth0.example');
    expect(sourcesOf(policy, 'frame-src')).toEqual(['https://tenant.auth0.example']);
    // Its profile pictures are shown only by a build that signs in with it.
    expect(sourcesOf(policy, 'img-src')).not.toContain('https://s.gravatar.com');
  });

  it('shows the pictures of Auth0 profiles in a build that signs in there', () => {
    const policy = contentSecurityPolicy(AUTH0, 'production', []);

    expect(sourcesOf(policy, 'connect-src')).toEqual([
      "'self'",
      'https://api.example.test',
      'https://tenant.auth0.example',
    ]);
    expect(sourcesOf(policy, 'img-src')).toContain('https://s.gravatar.com');
  });

  it("takes the API's address for the build's mode when none is given", () => {
    expect(sourcesOf(contentSecurityPolicy({}, 'staging', []), 'connect-src')).toEqual([
      "'self'",
      'https://accounter-staging.onrender.com',
    ]);
  });
});

describe('headersFile', () => {
  it('writes the headers under the path of every page', () => {
    expect(headersFile({ 'X-One': '1', 'X-Two': '2' })).toBe('/*\n  X-One: 1\n  X-Two: 2\n');
  });

  it('refuses a header that Cloudflare Pages would drop without a word', () => {
    expect(() => headersFile({ 'X-Long': 'a'.repeat(2000) })).toThrow('Cloudflare Pages');
  });
});

describe('the build', () => {
  it('writes headers that let every built page run', () => {
    const pages = { 'index.html': appPage(), 'en.html': '<script>english()</script>' };
    const { write, outDir } = build(pages, SESSIONS);

    write();

    const headers = readFileSync(path.join(outDir, '_headers'), 'utf8');
    for (const html of Object.values(pages)) {
      for (const script of inlineScripts(html)) {
        expect(headers).toContain(hashOf(script));
      }
    }
    expect(headers).not.toMatch(/script-src[^;]*unsafe/);
    expect(headers).toContain('  X-Content-Type-Options: nosniff');
    expect(headers).toContain('  Strict-Transport-Security: max-age=');
    // Without these, a browser would not ask for a passkey.
    expect(headers).toContain('publickey-credentials-get=(self)');
    expect(headers).toContain('publickey-credentials-create=(self)');
  });

  it('is served by `vite preview` with the same headers', () => {
    const { plugin, write } = build({ 'index.html': appPage() }, SESSIONS);
    write();
    const use = vi.fn<(middleware: Middleware) => void>();
    (plugin.configurePreviewServer as (server: PreviewServer) => void)({
      middlewares: { use },
    } as unknown as PreviewServer);
    const sent = new Map<string, string>();
    const next = vi.fn();

    use.mock.calls[0]![0](
      {},
      { setHeader: (name: string, value: string) => sent.set(name, value) },
      next,
    );

    expect(next).toHaveBeenCalledOnce();
    expect(sent.get('X-Frame-Options')).toBe('DENY');
    expect(sent.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(sent.get('Permissions-Policy')).toContain('camera=()');
  });
});
