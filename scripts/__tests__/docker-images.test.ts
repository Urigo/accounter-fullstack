import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');

describe('container images', () => {
  it('run the Node version the repo is developed and tested on', () => {
    const versions = [...read('docker/Dockerfile').matchAll(/^FROM node:(\d+\.\d+\.\d+)\b/gm)].map(
      match => match[1],
    );
    expect(versions).toEqual([read('.node-version').trim()]);
  });
});
