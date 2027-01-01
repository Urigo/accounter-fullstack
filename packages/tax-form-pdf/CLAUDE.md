# tax-form-pdf Package

Fills in the official PDF forms and reads them back. See `README.md`.

- Generic: no form, year or box position belongs here. Those live in the form's generator package.
- `src/fonts/embedded.ts` is generated from `assets/*.ttf` by `yarn embed-fonts`; never edit it by
  hand. A test fails if it drifts from `assets/`.
- `opcn1214-generator` and `israeli-payroll-forms` resolve it through its `dist`: build it first,
  and again after a change. It is not in the root tsconfig's `paths`, which would put its source
  outside their `rootDir`.
- `toVisual` handles one line without embeddings. Draw a file name or an id beside Hebrew as a text
  of its own, or it comes out reversed.
