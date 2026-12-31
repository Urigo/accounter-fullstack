import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** A blank official form: which one, where the tax authority publishes it, and its exact bytes */
export interface OfficialTemplate {
  /** The form's number, e.g. `1214` */
  form: string;
  /** The tax year the form is printed for */
  year: number;
  sourceUrl: string;
  /** SHA-256 of the file, in hex: the boxes were measured on these bytes and no others */
  sha256: string;
}

/** The blank form is not installed, or is not the file the boxes were measured on */
export class TemplateUnavailableError extends Error {
  readonly template: OfficialTemplate;
  readonly reason: 'missing' | 'changed';

  constructor(template: OfficialTemplate, reason: 'missing' | 'changed', path: string) {
    super(
      reason === 'missing'
        ? `The blank official form ${template.form} of ${template.year} is not installed at ${path}`
        : `The blank official form ${template.form} of ${template.year} at ${path} is not the expected file`,
    );
    this.name = 'TemplateUnavailableError';
    this.template = template;
    this.reason = reason;
  }
}

export function templateFileName({ form, year }: OfficialTemplate): string {
  return `${form}-${year}.pdf`;
}

export function isTemplate(template: OfficialTemplate, bytes: Uint8Array): boolean {
  return createHash('sha256').update(bytes).digest('hex') === template.sha256;
}

/** Reads the blank form from `directory` and checks that it is the expected file */
export async function loadTemplate(
  template: OfficialTemplate,
  directory: string,
): Promise<Uint8Array> {
  const path = join(directory, templateFileName(template));
  let bytes: Uint8Array;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new TemplateUnavailableError(template, 'missing', path);
    }
    throw error;
  }
  if (!isTemplate(template, bytes)) {
    throw new TemplateUnavailableError(template, 'changed', path);
  }
  return bytes;
}
