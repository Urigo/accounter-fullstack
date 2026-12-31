import type { Injector } from 'graphql-modules';
import {
  fillOfficial6111,
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
  type FillOfficial6111Input,
  type ListedValue,
} from '@accounter/shaam6111-generator/official-form';
import type { TaxFormForSignature } from '../../../__generated__/types.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { report1214BooksAddress } from '../../report-1214/helpers/report-1214-input.helper.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import type { Shaam6111FileProto } from '../types.js';
import { loadCompanyIdentity } from './company-identity.helper.js';
import { taxFormForSignature } from './tax-form-signature.helper.js';

export type Shaam6111FormDetails = Pick<FillOfficial6111Input, 'company' | 'preparer'>;

/**
 * What the paper form asks for and the file does not have: the company's name and addresses and who
 * prepared the return. They are the ones of the year's form 1214, so the two forms agree; one that
 * is not set stays blank on the form. The caller checks access to `ownerId`.
 */
export async function loadShaam6111FormDetails(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Shaam6111FormDetails> {
  const [identity, adminBusiness, profileRow] = await Promise.all([
    loadCompanyIdentity(injector, ownerId, year),
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
    injector.get(Report1214ProfileProvider).getProfileByOwnerAndYearLoader.load({ ownerId, year }),
  ]);
  const { company, preparer } = mapReport1214ProfileRow(profileRow, ownerId, year);
  return {
    company: {
      registeredName: identity.companyName,
      businessAddress: identity.address,
      booksAddress: report1214BooksAddress(company, adminBusiness),
    },
    preparer: {
      name: preparer.name,
      profession: preparer.profession,
      licensedDealerNumber: preparer.licensedDealerNumber,
    },
  };
}

/** The copies of the names beside the signature lines: the main box each one repeats */
const NAME_COPIES = [
  { copy: 'taxpayer', main: 'company:registeredName' },
  { copy: 'preparer', main: 'preparer:name' },
];

/**
 * The form repeats the two names beside the signatures of several pages, in smaller boxes. A name
 * too long for them is said once: with its main box, or as the copies when it fits that one.
 */
export function withoutRepeatedNames(continued: readonly ListedValue[]): ListedValue[] {
  let values = [...continued];
  for (const { copy, main } of NAME_COPIES) {
    const isCopy = ({ ref }: ListedValue) => new RegExp(`^page:\\d+:${copy}$`).test(ref);
    const [first, ...others] = values.filter(isCopy);
    if (!first) {
      continue;
    }
    if (values.some(({ ref }) => ref === main)) {
      values = values.filter(value => !isCopy(value));
      continue;
    }
    const pages = [first, ...others].map(({ ref }) => ref.split(':')[1]).join(', ');
    const once = { ...first, label: `${first.label} - העותק שליד החתימה (עמודים ${pages})` };
    values = values.filter(value => !others.includes(value)).map(v => (v === first ? once : v));
  }
  return values;
}

/** The tax authority's form 6111 filled in from a generated file, for the company to sign */
export function shaam6111OfficialForm(
  file: Pick<Shaam6111FileProto, 'bytes' | 'fileName' | 'contentHash' | 'generatedAt' | 'year'>,
  details: Shaam6111FormDetails,
): Promise<TaxFormForSignature> {
  return taxFormForSignature({
    form: '6111',
    year: file.year,
    // SHAAM's name for the file is the same for every report: the form's says what it is
    file: { ...file, fileName: `6111_${file.year}` },
    template: official6111Template(file.year),
    templatesDirectory: OFFICIAL_6111_TEMPLATES_DIRECTORY,
    fill: async (template, fileId) => {
      const filled = await fillOfficial6111({
        file: file.bytes,
        fileName: file.fileName,
        fileId,
        template,
        ...details,
        creationDate: file.generatedAt,
      });
      return { ...filled, continued: withoutRepeatedNames(filled.continued) };
    },
  });
}
