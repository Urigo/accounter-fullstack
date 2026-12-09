import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProfileDir, defaultProfileDirContext } from '../profile-dir.js';

const context = { homeDir: '/home/me', protectedDirs: ['/home/me/code/accounter'] };

describe('checkProfileDir', () => {
  it('accepts a full path outside the checkout, normalised', () => {
    expect(checkProfileDir('/home/me/.accounter/payoneer-profile/', context)).toEqual({
      ok: true,
      path: '/home/me/.accounter/payoneer-profile',
    });
  });

  it('expands a leading ~ to the home folder', () => {
    expect(checkProfileDir('~/.accounter/payoneer', context)).toEqual({
      ok: true,
      path: '/home/me/.accounter/payoneer',
    });
    expect(checkProfileDir('  ~  ', context)).toEqual({ ok: true, path: '/home/me' });
  });

  it('refuses a path missing its leading slash, suggesting a full one', () => {
    const result = checkProfileDir('home/me/.accounter/payoneer', context);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toMatch(/not a full path/);
    expect(!result.ok && result.message).toContain('/home/me/.accounter/payoneer-profile');
  });

  it("refuses another user's home folder", () => {
    const result = checkProfileDir('~someone/payoneer', context);
    expect(result.ok).toBe(false);
  });

  it('refuses a folder inside the checkout, however it is written', () => {
    for (const raw of [
      '/home/me/code/accounter',
      '/home/me/code/accounter/Users/me/profile',
      '~/code/accounter/tmp',
      '/home/me/other/../code/accounter/x',
    ]) {
      const result = checkProfileDir(raw, context);
      expect(result.ok, raw).toBe(false);
      expect(!result.ok && result.message, raw).toContain('/home/me/code/accounter');
    }
  });

  it('accepts a sibling whose name only starts like the checkout', () => {
    expect(checkProfileDir('/home/me/code/accounter-profiles', context).ok).toBe(true);
  });
});

describe('defaultProfileDirContext', () => {
  it('protects the repository the tests run in', () => {
    const { protectedDirs } = defaultProfileDirContext();
    expect(protectedDirs.length).toBeGreaterThan(0);
    const result = checkProfileDir(join(protectedDirs[0]!, 'payoneer-profile'));
    expect(result.ok).toBe(false);
  });
});
