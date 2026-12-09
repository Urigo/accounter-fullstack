import { afterEach, beforeEach } from 'vitest';

/**
 * Makes `process.platform` say `platform` in every test of the enclosing describe (or file), so
 * that expectations on the synthesized default user agent do not depend on the machine running them.
 */
export function stubPlatform(platform: NodeJS.Platform) {
  const real = process.platform;
  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: real });
  });
}
