import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fillOfficial1214,
  findOfficial1214Mismatches,
  loadTemplate,
  TemplateUnavailableError,
  UnprintableCharacterError,
} from '@accounter/opcn1214-generator/official-form';
import {
  fillReport1214OfficialForm,
  report1214OfficialForm,
} from '../report-1214-official-form.helper.js';

vi.mock('@accounter/opcn1214-generator/official-form', async importOriginal => ({
  ...(await importOriginal<object>()),
  loadTemplate: vi.fn(),
  fillOfficial1214: vi.fn(),
  findOfficial1214Mismatches: vi.fn(),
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

describe('fillReport1214OfficialForm', () => {
  const fill = () => fillReport1214OfficialForm(FILE, 2025, SIGNATORIES, { check: true });
  const pdf = new TextEncoder().encode('the form');

  it('reads the finished form back and names the blank it was filled on', async () => {
    vi.mocked(fillOfficial1214).mockResolvedValue({ pdf, pages: 3 } as Awaited<
      ReturnType<typeof fillOfficial1214>
    >);
    vi.mocked(findOfficial1214Mismatches).mockResolvedValue([]);
    expect(await fill()).toEqual({
      fileName: '1214_514000009_2025.pdf',
      pdf,
      pages: 3,
      template: { year: 2025, hash: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    expect(findOfficial1214Mismatches).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ file: FILE.bytes }),
      pdf,
    );
  });

  it('refuses a form that shows anything else than its file, without quoting it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fillOfficial1214).mockResolvedValue({ pdf, pages: 3 } as Awaited<
      ReturnType<typeof fillOfficial1214>
    >);
    vi.mocked(findOfficial1214Mismatches).mockResolvedValue(['a made-up name']);
    await expect(fill()).rejects.toMatchObject({ extensions: { code: 'TAX_FORM_MISMATCH' } });
    expect(JSON.stringify(log.mock.calls)).not.toContain('a made-up name');
  });
});
