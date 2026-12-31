# Honeycomb tokens

The design tokens and fonts of Honeycomb, the design system of
[GraphQL Hive](https://github.com/graphql-hive/console)'s new console (the `Cnsl_26` Figma file).
Accounter and Hive are both maintained by The Guild; this folder lets Accounter share Hive's look.

| Path         | What it is                                                              | Edited by           |
| ------------ | ----------------------------------------------------------------------- | ------------------- |
| `tokens.css` | The `--hc-*` custom properties, light and dark                          | `sync-honeycomb.ts` |
| `fonts/`     | Instrument Sans, JetBrains Mono and Redaction, with their OFL licences  | `sync-honeycomb.ts` |
| `theme.css`  | Names the tokens for Tailwind (`bg-hc-canvas`, `hc-voice-display`, ...) | hand                |
| `scales.css` | Tailwind's own colour scales (`gray-*`, `red-*`, ...) in Hive's hues    | hand                |
| `index.css`  | The tokens and the fonts, Hebrew included; imported by `../shared.css`  | hand                |

## Updating the copied files

`tokens.css` and `fonts/` come from `packages/web/design-tokens` in `graphql-hive/console`, at the
commit named at the top of each file. That package is MIT licensed (`LICENSE-graphql-hive.txt`) and
is generated from Figma, so the copies are not edited here: to change a value, change it upstream,
then copy again:

```sh
yarn workspace @accounter/client sync:honeycomb <full commit>
```

Without a commit it copies the current one again, which shows a hand edit as a diff. Only Hive's
default theme is copied, light and dark. Upstream has three more (Blueprint, Synthwave, Computing):
they are more than half of the stylesheet, the app has no switch for them, and their fonts have no
Hebrew letters.

After a sync, `__tests__/contrast.test.ts` says whether text and control edges can still be read in
both themes.

They are copied because `@graphql-hive/design-tokens` is a private workspace package that is not
published. When it is, depend on it and delete the copies and the script.

The Honeycomb components themselves (`@graphql-hive/honeycomb`) are not used. They are styled with
vanilla-extract on Base UI, take no `className`, and are unpublished too. Screens here are built
with Tailwind from the same tokens, following the components' styles.

## Using it

- `src/styles/shared.css` imports `index.css` (tokens and fonts) and `theme.css` (their Tailwind
  names), and the app's `src/index.css` imports it, so both are on every screen. The font files
  download only when text uses them. The scraper app imports the same `shared.css`, so a change
  there reaches it too.
- The same file points the shadcn colour tokens (`bg-card`, `text-muted-foreground`, `border-border`
  …) and Tailwind's `gray` scale at Honeycomb, which is how screens that were never edited take the
  look. `primary` is the pollen fill, with dark text on it: use it as a background, never as a text
  colour. For accent-coloured text use `text-hc-accent-fg`.
- New work should name the `hc-` utilities directly (`bg-hc-surface`, `text-hc-fg-2`) rather than
  `gray-*`.
- The app's theme is a `dark` class on the document, set by `ThemeProvider`
  (`src/providers/theme-provider.tsx`) from the switch in the header: light, dark or the system's
  setting, light by default. `index.html` sets the same class before the first paint, so keep its
  storage key in step with the provider's. In the dark theme Tailwind's colour scales are mirrored
  (`.dark` in `scales.css`), so `bg-gray-50` or `text-red-700` keep their meaning in both themes. Do
  not add a `dark:` variant that names a scale step: it would be mirrored twice. Printing is always
  light.
- The page is light unless an ancestor carries `.dark` or `data-theme="dark"`. A section can switch
  theme on its own, as the landing page's dark sections do.
- The edge of an input, select or checkbox is `border-input`, which has 3:1 contrast.
  `border-border` and `gray-200` are for rules between things and are fainter on purpose.
- The status and accent scales screens name directly (`red-*`, `amber-*`, `green-*`, `blue-*`,
  `indigo-*` and their neighbours) are Honeycomb's six "meadow" hues, and `--chart-1` … `--chart-5`
  are its chart colours. `scales.css` lists which Tailwind scale became which hue.

## Hebrew

Honeycomb's families cover Latin only. `theme.css` puts a Hebrew companion directly after each one:
Noto Sans Hebrew after Instrument Sans and after JetBrains Mono, and Frank Ruhl Libre after
Redaction. Without that, a Hebrew word in a sans line falls through to whatever the system has.
