import {
  loadTemplate,
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
} from '../../src/official-form/index.js';

/** The blank official form of a year. Throws when the PDF is not the one its checksum names */
export const officialForm = (year: number): Promise<Uint8Array> =>
  loadTemplate(official6111Template(year)!, OFFICIAL_6111_TEMPLATES_DIRECTORY);
