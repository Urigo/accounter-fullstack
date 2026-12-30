import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/** Where the browser keeps the chosen language, and the global the dictionary is handed over in. */
const STORAGE_KEY = 'accounter-lang';
const GLOBAL = '__accounterHebrew';

/** The dictionary's address on the dev server. */
const DEV_PATH = '@accounter/he.js';

/**
 * Loads the Hebrew dictionary with the page, before the app's code, and only in Hebrew.
 *
 * `t()` is called while modules load (column definitions, constants), so the dictionary has to be
 * there before the first of them runs. Awaiting it inside the module graph does that too, but the
 * bundler then stops merging shared code into the entry chunk: every page, in either language,
 * would start with some sixty small files instead of three. So the dictionary is a plain script of
 * its own. The page writes its tag while it is being parsed, which runs it before the app (a
 * module, and so deferred) and downloads both side by side.
 */
export function hebrewDictionary(directory: string): Plugin {
  let base = '/';
  let builtFile: string | null = null;
  return {
    name: 'accounter:hebrew-dictionary',
    configResolved(config) {
      base = config.base;
    },
    buildStart() {
      if (this.meta.watchMode) {
        return;
      }
      const source = dictionaryScript(directory);
      const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
      builtFile = `assets/he-${hash}.js`;
      this.emitFile({ type: 'asset', fileName: builtFile, source });
    },
    configureServer(server) {
      server.middlewares.use(`/${DEV_PATH}`, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(dictionaryScript(directory));
      });
    },
    transformIndexHtml(_html, context) {
      const file = context.server ? DEV_PATH : builtFile;
      return file
        ? [{ tag: 'script', children: loaderScript(base + file), injectTo: 'head-prepend' }]
        : [];
    },
  };
}

/**
 * Every `he/*.json` file as one script. The files are split by area only so that several people
 * can work on them at once; the keys share one namespace, and `dictionary.test.ts` fails when two
 * files translate the same English differently.
 */
export function dictionaryScript(directory: string): string {
  const hebrew: Record<string, string> = {};
  for (const name of readdirSync(directory).sort()) {
    if (name.endsWith('.json')) {
      Object.assign(hebrew, JSON.parse(readFileSync(path.join(directory, name), 'utf8')));
    }
  }
  return `globalThis.${GLOBAL}=${JSON.stringify(hebrew)};\n`;
}

/** The page's script: in Hebrew, the dictionary's tag, written where the parser stands. */
export function loaderScript(url: string): string {
  return `try{if(localStorage.getItem('${STORAGE_KEY}')==='he')document.write('<script src="${url}"><\\/script>')}catch{}`;
}
