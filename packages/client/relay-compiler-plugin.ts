import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';

const require = createRequire(import.meta.url);
const TAG = 'graphql`';

/**
 * Runs the Relay compiler (`relay.config.json`) when the dev server starts and after every change
 * to a file under `sourceDirectory` that holds a `graphql` tag, or to the schema.
 *
 * The compiler's own `--watch` needs Watchman, which nothing else here does. A run takes a
 * fraction of a second, so each one simply compiles everything.
 *
 * Dev server only. A build reads the artifacts `yarn generate` wrote, like the rest of the
 * generated GraphQL code.
 */
export function relayCompiler(options: {
  schema: string;
  sourceDirectory: string;
  artifactDirectory: string;
}): Plugin {
  let running = false;
  let queued = false;
  const withTags = new Set<string>();

  const compile = (): Promise<void> =>
    new Promise(done => {
      // The compiler refuses to start without its output folder, which is git-ignored.
      mkdirSync(options.artifactDirectory, { recursive: true });
      const binary: string = require('relay-compiler');
      const child = spawn(binary, [], {
        cwd: import.meta.dirname,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
      });
      child.stderr.on('data', chunk => {
        output += chunk;
      });
      child.on('close', code => {
        if (code !== 0) {
          console.error(`\n[relay] compile failed\n${output}`);
        }
        done();
      });
    });

  // One run at a time; a change that arrives during a run starts one more when it ends.
  const schedule = async (): Promise<void> => {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    do {
      queued = false;
      await compile();
    } while (queued);
    running = false;
  };

  const hasTag = (file: string): boolean => {
    try {
      return readFileSync(file, 'utf8').includes(TAG);
    } catch {
      return false;
    }
  };

  return {
    name: 'accounter:relay-compiler',
    apply: 'serve',
    configureServer(server) {
      const schema = path.resolve(options.schema);
      const sources = path.resolve(options.sourceDirectory) + path.sep;
      void schedule();
      server.watcher.add(schema);
      server.watcher.on('all', (_event, file) => {
        if (file === schema) {
          void schedule();
          return;
        }
        if (!file.startsWith(sources) || file.includes('__generated__') || !/\.tsx?$/.test(file)) {
          return;
        }
        // Recompile when a tag appears, changes or disappears.
        const had = withTags.has(file);
        const has = hasTag(file);
        if (has) {
          withTags.add(file);
        } else {
          withTags.delete(file);
        }
        if (had || has) {
          void schedule();
        }
      });
    },
  };
}
