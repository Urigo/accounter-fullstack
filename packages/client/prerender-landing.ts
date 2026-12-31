import path from 'node:path';
import { runnerImport, type Plugin } from 'vite';
import { PUBLIC_PAGES, publicPath } from './src/components/landing/landing-seo.js';

/**
 * The body of every public page as HTML, by address, rendered while the client is built.
 *
 * A crawler that does not run scripts sees only the HTML that is served, and a visitor sees nothing
 * else until the app has loaded. The page is the same component the app shows, so the two cannot
 * say different things.
 */
export async function renderLanding(): Promise<Record<string, string>> {
  const { module } = await runnerImport<typeof import('./src/components/landing/prerender.js')>(
    path.resolve(import.meta.dirname, './src/components/landing/prerender.tsx'),
    {
      configFile: false,
      root: import.meta.dirname,
      logLevel: 'error',
      resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
      plugins: [withoutTheBrowser()],
    },
  );
  return Object.fromEntries(
    PUBLIC_PAGES.map(page => [publicPath(page), module.renderPublicPage(page)]),
  );
}

const LOGIN_STUB = '\0landing-login-stub';
const EMPTY_STYLES = '\0landing-empty-styles';

/**
 * Leaves out what the HTML has no use for: the stylesheet (the client build has it), and the sign-in
 * hook, which brings the app's route table and does nothing until a button is pressed.
 */
function withoutTheBrowser(): Plugin {
  return {
    name: 'accounter:landing-without-the-browser',
    enforce: 'pre',
    resolveId(source) {
      if (source.endsWith('/hooks/use-login.js')) {
        return LOGIN_STUB;
      }
      return source.endsWith('.css') ? EMPTY_STYLES : null;
    },
    load(id) {
      if (id === LOGIN_STUB) {
        return 'export const useLogin = () => () => Promise.resolve();';
      }
      return id === EMPTY_STYLES ? 'export {};' : null;
    },
  };
}
