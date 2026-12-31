import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillOfficial6111 } from '@accounter/shaam6111-generator/official-form';
import { UnprintableCharacterError } from '@accounter/tax-form-pdf';
import { loadTemplate } from '@accounter/tax-form-pdf/templates';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { Report1214ProfileProvider } from '../../../report-1214/providers/report-1214-profile.provider.js';
import {
  loadShaam6111FormDetails,
  shaam6111OfficialForm,
  withoutRepeatedNames,
} from '../shaam6111-official-form.helper.js';

vi.mock('@accounter/shaam6111-generator/official-form', async importOriginal => ({
  ...(await importOriginal<object>()),
  fillOfficial6111: vi.fn(),
}));
vi.mock('@accounter/tax-form-pdf/templates', async importOriginal => ({
  ...(await importOriginal<object>()),
  loadTemplate: vi.fn(),
}));

const FILE = {
  year: 2025,
  bytes: new TextEncoder().encode('the file'),
  fileName: 'DKASPI.DAT',
  contentHash: 'ab12cd34ef567890'.repeat(4),
  generatedAt: new Date('2026-03-31T09:30:00Z'),
};
const DETAILS = {
  company: { registeredName: 'חברת דוגמה בע"מ' },
  preparer: { name: 'דנה דוגמה' },
};

afterEach(() => {
  vi.resetAllMocks();
});

const refusal = (message: string) =>
  expect.objectContaining({
    message: expect.stringContaining(message),
    extensions: { code: 'TAX_FORM_NOT_AVAILABLE' },
  });

describe('shaam6111OfficialForm', () => {
  it('fills the form in from the bytes of the file, and names what is not on the form itself', async () => {
    vi.mocked(fillOfficial6111).mockResolvedValue({
      pdf: new TextEncoder().encode('the form'),
      pages: 11,
      formPages: 10,
      continued: [{ ref: 'x', label: 'מאזן, שדה 1', text: '5' }],
      placed: [],
    } as unknown as Awaited<ReturnType<typeof fillOfficial6111>>);
    expect(await shaam6111OfficialForm(FILE, DETAILS)).toEqual({
      fileName: '6111_2025.pdf',
      encodedContent: btoa('the form'),
      pages: 11,
      onContinuationSheet: ['מאזן, שדה 1'],
    });
    expect(fillOfficial6111).toHaveBeenCalledWith(
      expect.objectContaining({
        ...DETAILS,
        file: FILE.bytes,
        fileName: 'DKASPI.DAT',
        fileId: 'ab12cd34ef56',
        creationDate: FILE.generatedAt,
      }),
    );
  });

  it('refuses a year without a form instead of using another year’s', async () => {
    await expect(shaam6111OfficialForm({ ...FILE, year: 2019 }, DETAILS)).rejects.toEqual(
      refusal('The official form 6111 of 2019 cannot be filled in yet'),
    );
    expect(loadTemplate).not.toHaveBeenCalled();
  });

  it('refuses a character the form cannot show, and says where to replace it', async () => {
    vi.mocked(fillOfficial6111).mockRejectedValue(
      new UnprintableCharacterError('☃', { ref: 'preparer:name', label: 'שם המסייע' }),
    );
    await expect(shaam6111OfficialForm(FILE, DETAILS)).rejects.toEqual(
      refusal('The form 6111 cannot show the character ☃ in "שם המסייע"'),
    );
  });
});

describe('withoutRepeatedNames', () => {
  const copies = [4, 5, 10].map(page => ({
    ref: `page:${page}:taxpayer`,
    label: 'שם הנישום',
    text: 'שם ארוך',
  }));
  const other = { ref: 'balanceSheet:1', label: 'מאזן, שדה 1', text: '5' };
  const labels = (values: Parameters<typeof withoutRepeatedNames>[0]) =>
    withoutRepeatedNames(values).map(({ label }) => label);

  it('says once that the copies of a name do not fit, and where they are', () => {
    expect(labels([...copies, other])).toEqual([
      'שם הנישום - העותק שליד החתימה (עמודים 4, 5, 10)',
      'מאזן, שדה 1',
    ]);
  });

  it('says only the name when it does not fit its main box either', () => {
    const main = { ref: 'company:registeredName', label: 'השם הרשום', text: 'שם ארוך' };
    expect(labels([main, ...copies])).toEqual(['השם הרשום']);
  });
});

describe('loadShaam6111FormDetails', () => {
  const loader = (row: object | null) => ({ load: async () => row });
  const injectorOf = (profile: object | null): Injector =>
    ({
      get: (provider: unknown) => {
        switch (provider) {
          case BusinessesProvider:
            return {
              getBusinessByIdLoader: loader({
                name: 'Example Ltd',
                hebrew_name: 'חברת דוגמה בע"מ',
                address_hebrew: 'רחוב הדוגמה 1',
                city: 'חיפה',
              }),
            };
          case AdminBusinessesProvider:
            return { getAdminBusinessByIdLoader: loader({ books_address: ' רחוב הדוגמה 2 ' }) };
          case Report1214ProfileProvider:
            return { getProfileByOwnerAndYearLoader: loader(profile) };
          default:
            throw new Error('unexpected provider');
        }
      },
    }) as unknown as Injector;

  it('takes the details of the year’s form 1214, its overrides first', async () => {
    const details = await loadShaam6111FormDetails(
      injectorOf({
        company: { registeredName: 'שם אחר בע"מ', booksAddress: 'רחוב הדוגמה 3' },
        preparer: { name: 'דנה דוגמה', profession: 'רו"ח', phone: '03-0000000' },
      }),
      'owner',
      2025,
    );
    expect(details).toEqual({
      company: {
        registeredName: 'שם אחר בע"מ',
        businessAddress: expect.stringContaining('רחוב הדוגמה 1'),
        booksAddress: 'רחוב הדוגמה 3',
      },
      preparer: { name: 'דנה דוגמה', profession: 'רו"ח', licensedDealerNumber: undefined },
    });
  });

  it('leaves the preparer empty when the year has no form 1214 details', async () => {
    const { company, preparer } = await loadShaam6111FormDetails(injectorOf(null), 'owner', 2025);
    expect(company).toMatchObject({
      registeredName: 'חברת דוגמה בע"מ',
      booksAddress: 'רחוב הדוגמה 2',
    });
    expect(Object.values(preparer).filter(Boolean)).toEqual([]);
  });
});
