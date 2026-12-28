import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { preloadScript, screenChunks } from '../../preload-route-chunks.js';

const chunk = (fileName: string, imports: string[], extra: Record<string, unknown> = {}) => ({
  type: 'chunk' as const,
  fileName,
  facadeModuleId: null as string | null,
  isEntry: false,
  imports,
  ...extra,
});

describe('screenChunks', () => {
  const bundle = {
    'index.js': chunk('index.js', ['vendor.js'], { isEntry: true }),
    'vendor.js': chunk('vendor.js', []),
    'screen.js': chunk('screen.js', ['vendor.js', 'table.js'], {
      facadeModuleId: '/app/screen.tsx',
    }),
    'table.js': chunk('table.js', ['icons.js']),
    'icons.js': chunk('icons.js', []),
    'other.js': chunk('other.js', ['icons.js'], { facadeModuleId: '/app/other.tsx' }),
    'style.css': { type: 'asset' as const },
  };

  it('lists the screen chunk and what it imports, without what the entry loads anyway', () => {
    expect(screenChunks(bundle, '/app/screen.tsx').sort()).toEqual([
      'icons.js',
      'screen.js',
      'table.js',
    ]);
  });

  it('finds nothing for a module no chunk starts from', () => {
    expect(screenChunks(bundle, '/app/missing.tsx')).toEqual([]);
  });

  it('matches a module path resolved with Windows backslashes to the forward-slash chunk id', () => {
    expect(screenChunks(bundle, '\\app\\screen.tsx').sort()).toEqual([
      'icons.js',
      'screen.js',
      'table.js',
    ]);
  });
});

describe('preloadScript', () => {
  function run(pathname: string): string[] {
    const links: { rel: string; href: string }[] = [];
    runInNewContext(preloadScript({ '/charges': ['/assets/a.js', '/assets/b.js'] }), {
      location: { pathname },
      document: {
        createElement: () => ({ rel: '', href: '' }),
        head: { appendChild: (link: { rel: string; href: string }) => links.push(link) },
      },
    });
    return links.map(link => `${link.rel} ${link.href}`);
  }

  it('preloads the files of the path the page was opened at', () => {
    expect(run('/charges')).toEqual(['modulepreload /assets/a.js', 'modulepreload /assets/b.js']);
    expect(run('/charges/')).toHaveLength(2);
  });

  it('preloads nothing anywhere else', () => {
    expect(run('/')).toEqual([]);
    expect(run('/charges/123')).toEqual([]);
    expect(run('/businesses')).toEqual([]);
  });
  it('matches an id segment against a UUID, and nothing else', () => {
    const links: string[] = [];
    const open = (pathname: string) =>
      runInNewContext(preloadScript({ '/businesses/:businessId': ['/assets/business.js'] }), {
        location: { pathname },
        document: {
          createElement: () => ({ href: '' }),
          head: { appendChild: (link: { href: string }) => links.push(`${pathname} ${link.href}`) },
        },
      });
    open('/businesses/bfe7ba3d-ff20-4f2a-8ece-6aa369b110af/');
    open('/businesses/ledger');
    open('/businesses');
    open('/businesses/bfe7ba3d-ff20-4f2a-8ece-6aa369b110af/extra');
    expect(links).toEqual([
      '/businesses/bfe7ba3d-ff20-4f2a-8ece-6aa369b110af/ /assets/business.js',
    ]);
  });

  it('preloads the shared files everywhere but at the excepted paths, each file once', () => {
    const open = (pathname: string): string[] => {
      const links: string[] = [];
      runInNewContext(
        preloadScript(
          { '/charges': ['/assets/a.js', '/assets/relay.js'] },
          { except: ['/', '/login'], files: ['/assets/user.js', '/assets/relay.js'] },
        ),
        {
          location: { pathname },
          document: {
            createElement: () => ({ href: '' }),
            head: { appendChild: (link: { href: string }) => links.push(link.href) },
          },
        },
      );
      return links;
    };
    expect(open('/')).toEqual([]);
    expect(open('/login/')).toEqual([]);
    expect(open('/reports')).toEqual(['/assets/user.js', '/assets/relay.js']);
    expect(open('/charges')).toEqual(['/assets/user.js', '/assets/relay.js', '/assets/a.js']);
  });
});
