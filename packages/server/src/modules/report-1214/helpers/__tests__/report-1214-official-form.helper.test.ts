import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillOfficial1214 } from '@accounter/opcn1214-generator/official-form';
import { UnprintableCharacterError } from '@accounter/tax-form-pdf';
import { loadTemplate, TemplateUnavailableError } from '@accounter/tax-form-pdf/templates';
import { report1214OfficialForm } from '../report-1214-official-form.helper.js';

vi.mock('@accounter/opcn1214-generator/official-form', async importOriginal => ({
  ...(await importOriginal<object>()),
  fillOfficial1214: vi.fn(),
}));
vi.mock('@accounter/tax-form-pdf/templates', async importOriginal => ({
  ...(await importOriginal<object>()),
  loadTemplate: vi.fn(),
}));

const FILE = {
  bytes: new TextEncoder().encode('the file'),
  fileName: '1214_514000009_2025.txt',
  contentHash: 'ab12cd34ef567890'.repeat(4),
  generatedAt: new Date('2026-03-31T09:30:00Z'),
};
const SIGNATORIES = [{ name: 'ישראל ישראלי', title: 'דירקטור' }];

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

const refusal = (message: string) =>
  expect.objectContaining({
    message: expect.stringContaining(message),
    extensions: { code: 'TAX_FORM_NOT_AVAILABLE' },
  });

describe('report1214OfficialForm', () => {
  it('fills the form in from the bytes of the file, with the start of its hash', async () => {
    vi.mocked(fillOfficial1214).mockResolvedValue({
      pdf: new TextEncoder().encode('the form'),
      pages: 3,
      continued: [{ ref: 'x', label: 'בעל מניות', text: 'דוגמה' }],
    } as unknown as Awaited<ReturnType<typeof fillOfficial1214>>);
    expect(await report1214OfficialForm(FILE, 2025, SIGNATORIES)).toEqual({
      fileName: '1214_514000009_2025.pdf',
      encodedContent: btoa('the form'),
      pages: 3,
      onContinuationSheet: ['בעל מניות'],
    });
    expect(fillOfficial1214).toHaveBeenCalledWith(
      expect.objectContaining({
        file: FILE.bytes,
        fileName: FILE.fileName,
        fileId: 'ab12cd34ef56',
        signatories: SIGNATORIES,
      }),
    );
  });

  it('refuses a year without a form instead of using another year’s', async () => {
    await expect(report1214OfficialForm(FILE, 2019, SIGNATORIES)).rejects.toEqual(
      refusal('The official form 1214 of 2019 cannot be filled in yet'),
    );
    expect(loadTemplate).not.toHaveBeenCalled();
  });

  it('refuses when the blank form is not on the server', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadTemplate).mockRejectedValue(
      Object.assign(Object.create(TemplateUnavailableError.prototype), { message: 'missing' }),
    );
    await expect(report1214OfficialForm(FILE, 2025, SIGNATORIES)).rejects.toEqual(
      refusal('is not installed on the server'),
    );
  });

  it.each([
    [{ ref: '1000:0:company.mailingAddress', label: 'מען למכתבים' }, 'in "מען למכתבים"', 'report'],
    [{ ref: 'signatory:1', label: 'הצהרה' }, 'the name or role of a signatory', 'signatories'],
  ])('refuses a character the form cannot show, and says where to replace it', async (value, where, edit) => {
    vi.mocked(fillOfficial1214).mockRejectedValue(new UnprintableCharacterError('☃', value));
    const error = await report1214OfficialForm(FILE, 2025, SIGNATORIES).catch((e: Error) => e);
    expect(error).toEqual(refusal('cannot show the character ☃'));
    expect((error as Error).message).toContain(where);
    expect((error as Error).message).toMatch(new RegExp(`Replace it in .*${edit}`));
  });
});
