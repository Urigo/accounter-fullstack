import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTO_SANS_HEBREW_BOLD, NOTO_SANS_HEBREW_REGULAR } from '../src/fonts/embedded.js';

const assets = join(import.meta.dirname, '..', 'assets');

describe('embedded fonts', () => {
  it('match the TTF files in assets/ (run `embed-fonts` after replacing one)', () => {
    expect(NOTO_SANS_HEBREW_REGULAR).toBe(
      readFileSync(join(assets, 'NotoSansHebrew-Regular.ttf')).toString('base64'),
    );
    expect(NOTO_SANS_HEBREW_BOLD).toBe(
      readFileSync(join(assets, 'NotoSansHebrew-Bold.ttf')).toString('base64'),
    );
  });

  it('ship with their license', () => {
    expect(readFileSync(join(assets, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });
});
