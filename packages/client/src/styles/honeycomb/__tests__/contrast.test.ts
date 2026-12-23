import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Holds the colour pairs the app reads by to WCAG AA in both themes: 4.5:1 for text and 3:1 for the
 * edge of a control. The tokens are copied from Hive and the scales are mixed from them, so either
 * can move a pair under the line without any screen changing.
 */
type Theme = 'light' | 'dark';
type Colour = readonly [red: number, green: number, blue: number];

const folder = path.resolve(import.meta.dirname, '..');
const css = ['tokens.css', 'scales.css']
  .map(file => readFileSync(path.join(folder, file), 'utf8'))
  .join('\n')
  .replaceAll(/\/\*[^]*?\*\//g, '');

const variables: Record<Theme, Map<string, string>> = { light: new Map(), dark: new Map() };
for (const [, selector = '', body = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const theme: Theme = selector.includes('.dark') ? 'dark' : 'light';
  for (const [, name = '', value = ''] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    variables[theme].set(name, value.replaceAll(/\s+/g, ' ').trim());
  }
}

const toLinear = (value: number): number =>
  value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** A colour in linear Display P3, the space the tokens are written in. */
function resolve(value: string, theme: Theme): Colour {
  const variable = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (variable) {
    const next = (theme === 'dark' && variables.dark.get(variable)) || variables.light.get(variable);
    if (!next) {
      throw new Error(`${variable} is not defined`);
    }
    return resolve(next, theme);
  }
  const p3 = /^color\(display-p3 ([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value);
  if (p3) {
    return [toLinear(Number(p3[1])), toLinear(Number(p3[2])), toLinear(Number(p3[3]))];
  }
  // Mixed in linear light, not in OKLab as a browser does. Between two neighbouring steps of one hue
  // the difference in contrast is a few hundredths.
  const mix = /^color-mix\( ?in oklab, (var\([^)]+\)) (\d+)%, (var\([^)]+\)) ?\)$/.exec(value);
  if (mix) {
    const first = resolve(mix[1] as string, theme);
    const second = resolve(mix[3] as string, theme);
    const share = Number(mix[2]) / 100;
    const at = (index: 0 | 1 | 2): number => first[index] * share + second[index] * (1 - share);
    return [at(0), at(1), at(2)];
  }
  throw new Error(`Cannot read the colour ${value}`);
}

function luminance(name: string, theme: Theme): number {
  const [red, green, blue] = resolve(`var(${name})`, theme);
  return 0.228_97 * red + 0.691_74 * green + 0.079_29 * blue;
}

function contrast(foreground: string, background: string, theme: Theme): number {
  const a = luminance(foreground, theme);
  const b = luminance(background, theme);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const SURFACE = '--hc-bg-surface';
const CANVAS = '--hc-bg-canvas';
const HUES = ['red', 'amber', 'green', 'blue', 'indigo', 'pink'];

const text: [foreground: string, background: string][] = [
  ...['500', '600', '700', '900'].flatMap((step): [string, string][] => [
    [`--color-gray-${step}`, SURFACE],
    [`--color-gray-${step}`, CANVAS],
    [`--color-gray-${step}`, '--color-gray-50'],
    [`--color-gray-${step}`, '--color-gray-100'],
  ]),
  ...HUES.flatMap((hue): [string, string][] => [
    [`--color-${hue}-500`, SURFACE],
    [`--color-${hue}-600`, SURFACE],
    [`--color-${hue}-700`, `--color-${hue}-50`],
    [`--color-${hue}-700`, `--color-${hue}-100`],
    [`--color-${hue}-800`, `--color-${hue}-100`],
  ]),
  ['--hc-text-secondary', CANVAS],
  ['--hc-text-tertiary', SURFACE],
  ['--hc-accent-text', SURFACE],
  ['--hc-status-danger', SURFACE],
  ['--hc-on-primary', '--hc-fill-primary'],
];

/** `text-white` on a filled badge or button: white in light, the surface colour in dark. */
const onFill = HUES.flatMap(hue => [`--color-${hue}-500`, `--color-${hue}-600`]);

describe.each<Theme>(['light', 'dark'])('contrast in the %s theme', theme => {
  it.each(text)('%s reads on %s', (foreground, background) => {
    expect(contrast(foreground, background, theme)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(onFill)('white text reads on %s', fill => {
    const white = theme === 'dark' ? SURFACE : '--hc-palette-wax-0';
    expect(contrast(white, fill, theme)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the edge of a control', () => {
    expect(contrast('--hc-border-control', SURFACE, theme)).toBeGreaterThanOrEqual(3);
  });
});
