import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Copies Honeycomb's design tokens and fonts from `graphql-hive/console` into
 * `src/styles/honeycomb`, at one commit. The package is not published, so this is how the copy is
 * brought up to date:
 *
 *   yarn workspace @accounter/client sync:honeycomb <commit>
 *
 * Without a commit it copies the one `tokens.css` already names, which shows whether the copy was
 * edited by hand. Hive's default theme is kept, light and dark. The other themes (Blueprint,
 * Synthwave, Computing), their palettes and their fonts are left out: the app has no switch for
 * them, they are more than half of the stylesheet, and none of their fonts has Hebrew letters.
 */
const PACKAGE = 'packages/web/design-tokens';
const TARGET = path.join(import.meta.dirname, 'src/styles/honeycomb');
const FAMILIES = ['Instrument Sans Variable', 'JetBrains Mono Variable', 'Redaction'];
const LICENSES = ['instrument-sans', 'jetbrains-mono', 'redaction'];

/** The rules at the top level of a stylesheet, each with the comment above it. */
function rules(css: string): string[] {
  return css
    .split(/(?<=^\})\n+/m)
    .map(rule => rule.trim())
    .filter(Boolean);
}

/** Hive's default theme out of the stylesheet with every theme, without the others' palettes. */
export function defaultThemeOnly(css: string): string {
  const named = /\[data-theme='(?!light'|dark')[^']+'\]/;
  const all = rules(css);
  const kept = all.filter(rule => !named.test(rule)).join('\n\n');
  const dropped = all.filter(rule => named.test(rule)).join('\n');

  const families = (text: string): Set<string> =>
    new Set([...text.matchAll(/var\(--hc-palette-([a-z]+)-/g)].map(match => match[1] as string));
  const used = families(kept);
  const unused = [...families(dropped)].filter(family => !used.has(family));

  return `${unused.reduce(
    (text, family) =>
      text.replaceAll(new RegExp(String.raw`^ +--hc-palette-${family}-[^;]+;\n`, 'gm'), ''),
    kept,
  )}\n`;
}

/** The `@font-face` rules of the families the default theme uses. */
export function defaultFontsOnly(css: string): string {
  return rules(css)
    .filter(rule => FAMILIES.some(family => rule.includes(`font-family: '${family}'`)))
    .map(rule => rule.slice(rule.indexOf('@font-face')))
    .join('\n\n')
    .concat('\n');
}

async function download(commit: string, file: string): Promise<Buffer> {
  const url = `https://raw.githubusercontent.com/graphql-hive/console/${commit}/${PACKAGE}/${file}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function sync(commit: string): Promise<void> {
  const [tokens, fonts] = await Promise.all([
    download(commit, 'src/tokens.css'),
    download(commit, 'fonts/fonts.css'),
  ]);
  const header = `/*\n * Copied from graphql-hive/console at ${commit}\n * by sync-honeycomb.ts. Do not edit: see README.md.\n */\n\n`;
  const fontFaces = defaultFontsOnly(fonts.toString());
  const files = [
    ...[...fontFaces.matchAll(/url\('\.\/([\w-]+\.woff2)'\)/g)].map(match => match[1] as string),
    ...LICENSES.map(name => `LICENSE-${name}.txt`),
  ];
  const contents = await Promise.all(files.map(file => download(commit, `fonts/${file}`)));

  mkdirSync(path.join(TARGET, 'fonts'), { recursive: true });
  writeFileSync(
    path.join(TARGET, 'tokens.css'),
    header + defaultThemeOnly(tokens.toString().replace(/^\/\*[^]*?\*\/\s*/, '')),
  );
  writeFileSync(path.join(TARGET, 'fonts/fonts.css'), header + fontFaces);
  for (const [index, file] of files.entries()) {
    writeFileSync(path.join(TARGET, 'fonts', file), contents[index] as Buffer);
  }

  const extra = readdirSync(path.join(TARGET, 'fonts')).filter(
    file => file !== 'fonts.css' && !files.includes(file),
  );
  console.log(`Honeycomb tokens and ${files.length} font files copied from ${commit}.`);
  if (extra.length > 0) {
    console.log(`No longer used, delete them: ${extra.join(', ')}`);
  }
}

if (import.meta.main) {
  const current = /graphql-hive\/console at ([0-9a-f]{40})/.exec(
    readFileSync(path.join(TARGET, 'tokens.css'), 'utf8'),
  )?.[1];
  const commit = process.argv[2] ?? current;
  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error('Pass the full commit of graphql-hive/console to copy from.');
  }
  await sync(commit);
}
