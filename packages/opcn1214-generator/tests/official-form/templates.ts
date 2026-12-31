import {
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
} from '../../src/official-form/index.js';

/** The blank official form of a year */
export const officialForm = (year: number): Promise<Uint8Array> =>
  loadTemplate(official1214Template(year)!, OFFICIAL_1214_TEMPLATES_DIRECTORY);
