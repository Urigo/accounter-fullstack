# Honeycomb tokens

The design tokens and fonts of Honeycomb, the design system of
[GraphQL Hive](https://github.com/graphql-hive/console)'s new console (the `Cnsl_26` Figma file).
Accounter and Hive are both maintained by The Guild; this folder lets Accounter share Hive's look.

| Path         | What it is                                                              | Edited by |
| ------------ | ----------------------------------------------------------------------- | --------- |
| `tokens.css` | The `--hc-*` custom properties, light and dark                          | copied    |
| `fonts/`     | Instrument Sans, JetBrains Mono and Redaction, with their OFL licences  | copied    |
| `theme.css`  | Names the tokens for Tailwind (`bg-hc-canvas`, `hc-voice-display`, ...) | hand      |
| `index.css`  | What a screen imports to get the tokens and the fonts, Hebrew included  | hand      |

## Where the copied files come from

`tokens.css` and `fonts/` are copies of `packages/web/design-tokens/src/tokens.css` and
`packages/web/design-tokens/fonts/` from the `honeycomb-foundations` branch of
`graphql-hive/console`, at commit `35004f6a93b18835019db87799359256bfad5dfd`. That package is MIT
licensed (`LICENSE-graphql-hive.txt`) and is generated from Figma, so the copies are not edited
here: to change a value, change it upstream and copy the file again.

They are copied because `@graphql-hive/design-tokens` is a private workspace package that is not
published. When it is, depend on it and delete the copies.

The Honeycomb components themselves (`@graphql-hive/honeycomb`) are not used. They are styled with
vanilla-extract on Base UI, take no `className`, and are unpublished too. Screens here are built
with Tailwind from the same tokens, following the components' styles.

## Using it

- `theme.css` is imported by the app's `src/index.css`, so the utilities exist everywhere. They
  resolve to nothing until `tokens.css` is on the page.
- A screen that uses them imports `styles/honeycomb/index.css` and sets `data-theme="light"` (or
  `"dark"`) on its root. Today that is the landing page only, so the tokens and fonts download with
  its chunk and not with the app.

## Hebrew

Honeycomb's families cover Latin only. `theme.css` puts a Hebrew companion directly after each one:
Noto Sans Hebrew after Instrument Sans and after JetBrains Mono, and Frank Ruhl Libre after
Redaction. Without that, a Hebrew word in a sans line falls through to whatever the system has.
