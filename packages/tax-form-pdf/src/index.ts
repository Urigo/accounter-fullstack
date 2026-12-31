/**
 * @accounter/tax-form-pdf: fills the flat PDF forms of the Israel Tax Authority. It knows how to
 * draw on a page; which value goes in which box is in the package of each form.
 */
export { detectDirection, hasRtl, resolveLevels, toVisual, type TextDirection } from './bidi.js';
export { NOTO_SANS_HEBREW_BOLD, NOTO_SANS_HEBREW_REGULAR } from './fonts/embedded.js';
export { UnprintableCharacterError } from './text.js';
export {
  fillForm,
  SEE_CONTINUATION,
  type ContinuationSheet,
  type FilledForm,
  type FillFormInput,
  type FormBox,
  type FormValue,
  type ListedValue,
  type PlacedValue,
  type SheetSection,
  type SignatureBlock,
} from './fill.js';
