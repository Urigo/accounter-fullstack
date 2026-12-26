import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The public site's palette is checked here rather than in a rendered page: every tone has to keep
 * its body, secondary, headline, danger and button text readable. The CSS is the source of truth.
 */

type Rule = { selector: string; body: string; order: number };

function parseRules(css: string): Rule[] {
  const withoutComments = css.replaceAll(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  let index = 0;
  let order = 0;

  while (index < withoutComments.length) {
    const open = withoutComments.indexOf('{', index);
    if (open === -1) {
      break;
    }
    const selector = withoutComments.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < withoutComments.length && depth > 0) {
      if (withoutComments[cursor] === '{') {
        depth += 1;
      } else if (withoutComments[cursor] === '}') {
        depth -= 1;
      }
      cursor += 1;
    }
    const body = withoutComments.slice(open + 1, cursor - 1);
    if (!selector.startsWith('@') && !body.includes('{')) {
      rules.push({ selector, body, order: order++ });
    }
    index = cursor;
  }
  return rules;
}

function declarations(body: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1];
    const value = match[2]?.trim();
    if (name && value) {
      values[name] = value;
    }
  }
  return values;
}

const css = readFileSync(path.resolve(import.meta.dirname, '../public.css'), 'utf8');
const rules = parseRules(css);

function block(predicate: (selector: string) => boolean): Record<string, string> {
  const found = rules.find(rule => predicate(rule.selector));
  if (!found) {
    throw new Error('Expected a rule in public.css');
  }
  return declarations(found.body);
}

const rawPalette = block(selector => selector.trim() === '.public-site');

const toneBlocks = {
  ink: block(selector => selector.includes("[data-pub-tone='ink']")),
  paper: block(
    selector => selector.includes("[data-pub-tone='paper']") && !selector.includes('html.dark'),
  ),
  'paper-dark': block(
    selector => selector.includes('html.dark') && selector.includes("[data-pub-tone='paper']"),
  ),
  mist: block(
    selector => selector.includes("[data-pub-tone='mist']") && !selector.includes('html.dark'),
  ),
  'mist-dark': block(
    selector => selector.includes('html.dark') && selector.includes("[data-pub-tone='mist']"),
  ),
} as const;

type ToneName = keyof typeof toneBlocks;

function resolve(name: string, tone: Record<string, string>, seen = new Set<string>()): string {
  const key = name.startsWith('pub-') ? name : `pub-${name}`;
  if (seen.has(key)) {
    throw new Error(`Circular token --${key}`);
  }
  seen.add(key);
  const raw = tone[key] ?? rawPalette[key];
  if (!raw) {
    throw new Error(`Missing token --${key}`);
  }
  const variable = /^var\(--([a-z0-9-]+)\)$/i.exec(raw);
  if (variable?.[1]) {
    return resolve(variable[1], tone, seen);
  }
  return raw;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map(char => char + char)
          .join('')
      : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Not a hex colour: ${hex}`);
  }
  return [0, 2, 4].map(offset => parseInt(full.slice(offset, offset + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const TONES = Object.keys(toneBlocks) as ToneName[];

const PAIRS: { foreground: string; background: string; minimum?: number }[] = [
  { foreground: 'fg', background: 'bg' },
  { foreground: 'fg-2', background: 'bg' },
  { foreground: 'fg-3', background: 'bg' },
  { foreground: 'fg', background: 'card-solid' },
  { foreground: 'fg-2', background: 'card-solid' },
  { foreground: 'accent-fg', background: 'bg' },
  { foreground: 'accent-fg', background: 'card-solid' },
  { foreground: 'danger', background: 'bg' },
  { foreground: 'danger', background: 'card-solid' },
  { foreground: 'b1-fg', background: 'b1-bg' },
  { foreground: 'b2-fg', background: 'b2-bg' },
];

describe.each(TONES)('the %s tone', toneName => {
  const tone = { ...rawPalette, ...toneBlocks[toneName] };

  it.each(PAIRS)(
    'keeps $foreground readable on $background',
    ({ foreground, background, minimum = 4.5 }) => {
      const bgToken = resolve(background, tone);
      const resolvedBackground = bgToken === 'transparent' ? resolve('bg', tone) : bgToken;
      const resolvedForeground = resolve(foreground, tone);
      const ratio = contrast(resolvedForeground, resolvedBackground);
      expect(
        ratio,
        `${toneName}: ${foreground} ${resolvedForeground} on ${background} ${resolvedBackground} is ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(minimum);
    },
  );

  it('gives the primary button its own readable pairing', () => {
    expect(resolve('b1-fg', tone)).not.toBe(resolve('b1-bg', tone));
  });
});

describe('the tones themselves', () => {
  it('uses white and ink, with mist between them and separate dark versions', () => {
    expect(resolve('bg', { ...rawPalette, ...toneBlocks.paper })).toBe('#ffffff');
    expect(resolve('bg', { ...rawPalette, ...toneBlocks.mist })).toBe('#f4f7fc');
    expect(resolve('bg', { ...rawPalette, ...toneBlocks.ink })).toBe('#080a0e');
    expect(resolve('bg', { ...rawPalette, ...toneBlocks['paper-dark'] })).toBe('#0b0e13');
    expect(resolve('bg', { ...rawPalette, ...toneBlocks['mist-dark'] })).toBe('#0e141d');
    expect(resolve('bg', { ...rawPalette, ...toneBlocks.paper })).not.toBe(
      resolve('bg', { ...rawPalette, ...toneBlocks['paper-dark'] }),
    );
  });

  it('keeps one cobalt accent: darker on light tones, lighter on dark ones', () => {
    expect(resolve('accent-fg', { ...rawPalette, ...toneBlocks.paper })).toBe('#3562bd');
    expect(resolve('accent-fg', { ...rawPalette, ...toneBlocks.mist })).toBe('#3562bd');
    expect(resolve('accent-fg', { ...rawPalette, ...toneBlocks['paper-dark'] })).toBe('#9db4ff');
    expect(resolve('accent-fg', { ...rawPalette, ...toneBlocks.ink })).toBe('#9db4ff');
    expect(resolve('accent-fg', { ...rawPalette, ...toneBlocks['mist-dark'] })).toBe('#9db4ff');
  });
});
