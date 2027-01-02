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

  it('are all part of a release, which tells each one that it builds by its name', () => {
    const bake = read('docker/release.hcl');
    const targets = [...bake.matchAll(/^target "([\w-]+)" \{\n(.+?)\n\}/gms)].map(
      ([, target, body]) => {
        expect(body).toContain(`/accounter-${target}:`);
        return target;
      },
    );
    const group = /^group "default" \{\n  targets = (\[.+\])$/m.exec(bake)![1]!;
    expect((JSON.parse(group) as string[]).toSorted()).toEqual(targets.toSorted());
    const release = read('.github/workflows/release.yml');
    const images = [...release.matchAll(/images="([^"]+)"/g)].flatMap(([, names]) =>
      names!.split(' ').filter(name => name !== '$images'),
    );
    expect(images.toSorted()).toEqual(targets.map(target => `accounter-${target}`).toSorted());
  });
});
