import {
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
  TemplateUnavailableError,
} from '../../src/official-form/index.js';

/** The blank official form of a year; undefined, with a warning, where it was not downloaded */
export async function installedTemplate(year: number): Promise<Uint8Array | undefined> {
  try {
    return await loadTemplate(official1214Template(year)!, OFFICIAL_1214_TEMPLATES_DIRECTORY);
  } catch (error) {
    if (!(error instanceof TemplateUnavailableError)) throw error;
    console.warn(
      `Skipping the tests on the official form 1214 of ${year}: the blank PDF is not installed. Run \`yarn workspace @accounter/opcn1214-generator fetch-templates\`.`,
    );
    return undefined;
  }
}
