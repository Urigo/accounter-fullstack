import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/**
 * Each Playwright release launches one exact Chromium build, and the base image ships the build of
 * its own version. With any other version of the package the browser is missing at run time: the
 * service starts, but every body→PDF render fails.
 */
describe('Docker image', () => {
  it('is of the Playwright version the package depends on', () => {
    const { dependencies } = JSON.parse(read('../../package.json')) as {
      dependencies: Record<string, string>;
    };
    const tags = [
      ...read('../../Dockerfile').matchAll(/^FROM mcr\.microsoft\.com\/playwright:v(\S+)/gm),
    ].map(match => match[1]);

    // The build stage and the production stage.
    expect(tags).toEqual([dependencies['playwright'], dependencies['playwright']]);
  });
});
