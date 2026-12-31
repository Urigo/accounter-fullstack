/**
 * Downloads the blank forms of the tax authority that `templates/` does not have, for a new tax year:
 * `yarn workspace @accounter/shaam6111-generator fetch-templates`. A file is kept only when it is byte
 * for byte the one the boxes were measured on.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isTemplate,
  loadTemplate,
  templateFileName,
  TemplateUnavailableError,
} from '@accounter/tax-form-pdf/templates';
import {
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
  official6111Years,
} from '../src/official-form/templates.js';

for (const year of official6111Years()) {
  const template = official6111Template(year)!;
  const name = templateFileName(template);
  try {
    await loadTemplate(template, OFFICIAL_6111_TEMPLATES_DIRECTORY);
    console.log(`${name}: already here`);
    continue;
  } catch (error) {
    if (!(error instanceof TemplateUnavailableError)) throw error;
  }
  const response = await fetch(template.sourceUrl);
  if (!response.ok) {
    throw new Error(`${name}: ${template.sourceUrl} answered ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!isTemplate(template, bytes)) {
    throw new Error(
      `${name}: the file at ${template.sourceUrl} is not the expected one. The tax authority may have published a new edition: measure its boxes before changing the checksum.`,
    );
  }
  await writeFile(join(OFFICIAL_6111_TEMPLATES_DIRECTORY, name), bytes);
  console.log(`${name}: downloaded`);
}
