import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * A route whose screen loads from a chunk of its own, and the module that chunk starts from. A
 * `:name` segment of the path stands for an id (a UUID), as in `/businesses/:businessId`.
 */
export type PreloadedRoute = { path: string; module: string };

type BundleChunk = {
  type: 'chunk';
  fileName: string;
  facadeModuleId: string | null;
  isEntry: boolean;
  imports: string[];
};
type Bundle = Record<string, BundleChunk | { type: 'asset' }>;

/**
 * Starts loading a screen's chunks with the page itself, for a page opened at that screen's URL.
 *
 * A screen behind a lazy route loads once the entry chunk has downloaded, run and matched the URL:
 * its chunks are requested only then, one round trip after the entry's. For the screen people open
 * the app on (All Charges), that wait comes before its query can be sent. The plugin adds a small
 * script to the page that, at one of the given paths, adds a `modulepreload` link for each chunk
 * the screen needs and the entry does not already load, so they download alongside the entry. A
 * page opened at any other path loads nothing more.
 *
 * Only the build is changed: the dev server serves modules one by one.
 */
export function preloadRouteChunks(routes: readonly PreloadedRoute[]): Plugin {
  let root = '';
  let base = '/';
  return {
    name: 'accounter:preload-route-chunks',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        if (!context.bundle) {
          return;
        }
        const bundle = context.bundle as unknown as Bundle;
        const files: Record<string, string[]> = {};
        for (const route of routes) {
          const chunks = screenChunks(bundle, path.resolve(root, route.module));
          if (chunks.length === 0) {
            throw new Error(`No chunk starts from ${route.module}, to preload for ${route.path}`);
          }
          files[route.path] = chunks.map(file => base + file);
        }
        return [{ tag: 'script', children: preloadScript(files), injectTo: 'head-prepend' }];
      },
    },
  };
}

function chunksOf(bundle: Bundle): Map<string, BundleChunk> {
  const chunks = new Map<string, BundleChunk>();
  for (const output of Object.values(bundle)) {
    if (output.type === 'chunk') {
      chunks.set(output.fileName, output);
    }
  }
  return chunks;
}

/** A chunk and every chunk it imports statically, transitively. */
function withStaticImports(chunks: Map<string, BundleChunk>, start: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...start];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    queue.push(...(chunks.get(file)?.imports ?? []));
  }
  return seen;
}

/**
 * The chunks a screen needs, its own first, leaving out those the entry loads anyway (Vite
 * preloads those itself). Empty when no chunk starts from the module.
 */
export function screenChunks(bundle: Bundle, module: string): string[] {
  const chunks = chunksOf(bundle);
  const screen = [...chunks.values()].find(chunk => chunk.facadeModuleId === module);
  if (!screen) {
    return [];
  }
  const entries = [...chunks.values()].filter(chunk => chunk.isEntry).map(chunk => chunk.fileName);
  const loadedByEntry = withStaticImports(chunks, entries);
  return [...withStaticImports(chunks, [screen.fileName])].filter(file => !loadedByEntry.has(file));
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** A route path as a regular expression, each `:name` segment matching a UUID. */
function pathPattern(routePath: string): string {
  const segments = routePath
    .split('/')
    .map(segment =>
      segment.startsWith(':') ? UUID : segment.replaceAll(/[$()*+.?[\\\]^{|}]/g, '\\$&'),
    );
  return `^${segments.join('/')}$`;
}

/**
 * The page's script: at one of the paths (a trailing slash ignored), a `modulepreload` link for
 * each of its files.
 */
export function preloadScript(files: Record<string, string[]>): string {
  const exact: Record<string, string[]> = {};
  const patterns: [string, string[]][] = [];
  for (const [routePath, routeFiles] of Object.entries(files)) {
    if (routePath.includes(':')) {
      patterns.push([pathPattern(routePath), routeFiles]);
    } else {
      exact[routePath] = routeFiles;
    }
  }
  return `(function(){var p=location.pathname.replace(/\\/+$/,''),f=${JSON.stringify(exact)}[p],r=${JSON.stringify(patterns)};for(var i=0;!f&&i<r.length;i++)if(new RegExp(r[i][0]).test(p))f=r[i][1];if(f)for(var j=0;j<f.length;j++){var l=document.createElement('link');l.rel='modulepreload';l.href=f[j];document.head.appendChild(l)}})()`;
}
