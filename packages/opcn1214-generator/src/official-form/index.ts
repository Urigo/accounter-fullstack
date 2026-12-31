/**
 * @accounter/opcn1214-generator/official-form: the tax authority's own form 1214, filled in from a
 * transmission file. For Node: the main entry point stays free of PDF code and of file access.
 */
export { loadTemplate, TemplateUnavailableError } from '@accounter/tax-form-pdf/templates';
export type { OfficialTemplate } from '@accounter/tax-form-pdf/templates';
export type { FilledForm, PlacedValue } from '@accounter/tax-form-pdf';
export { UnprintableCharacterError } from '@accounter/tax-form-pdf';
export { findOfficial1214Mismatches } from './check.js';
export { fillOfficial1214, type FillOfficial1214Input, type Signatory1214 } from './fill.js';
export {
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
  official1214Years,
} from './templates.js';
