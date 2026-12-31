/**
 * @accounter/shaam6111-generator/official-form: the tax authority's own form 6111, filled in from a
 * transmission file. For Node: the main entry point stays free of PDF code and of file access.
 */
export { loadTemplate, TemplateUnavailableError } from '@accounter/tax-form-pdf/templates';
export type { OfficialTemplate } from '@accounter/tax-form-pdf/templates';
export type { FilledForm, ListedValue, PlacedValue } from '@accounter/tax-form-pdf';
export { UnprintableCharacterError } from '@accounter/tax-form-pdf';
export { findOfficial6111Mismatches } from './check.js';
export { fillOfficial6111, type FillOfficial6111Input } from './fill.js';
export {
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
  official6111Years,
} from './templates.js';
