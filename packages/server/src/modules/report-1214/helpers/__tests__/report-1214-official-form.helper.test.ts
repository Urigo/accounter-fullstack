import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fillOfficial1214,
  loadTemplate,
  TemplateUnavailableError,
  UnprintableCharacterError,
} from '@accounter/opcn1214-generator/official-form';
import { report1214OfficialForm } from '../report-1214-official-form.helper.js';

vi.mock('@accounter/opcn1214-generator/official-form', async importOriginal => ({
  ...(await importOriginal<object>()),
  loadTemplate: vi.fn(),
  fillOfficial1214: vi.fn(),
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
    } as Awaited<ReturnType<typeof fillOfficial1214>>);
    expect(await report1214OfficialForm(FILE, 2025, SIGNATORIES)).toEqual({
      fileName: '1214_514000009_2025.pdf',
      encodedContent: btoa('the form'),
      pages: 3,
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

  it('refuses a character the form cannot show, and says which', async () => {
    vi.mocked(fillOfficial1214).mockRejectedValue(
      Object.assign(Object.create(UnprintableCharacterError.prototype), {
        character: '☃',
        text: 'שלג ☃',
      }),
    );
    await expect(report1214OfficialForm(FILE, 2025, SIGNATORIES)).rejects.toEqual(
      refusal('cannot show the character ☃ of "שלג ☃"'),
    );
  });
});
