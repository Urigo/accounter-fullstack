import type {
  CountryBreakdown,
  CountryBreakdownCode,
  CountryCode,
  ForeignAppendix,
  ForeignAppendixCode,
} from '@accounter/opcn1214-generator';
import {
  OTHER_INCOME,
  OTHER_INCOME_TAX,
  PARTICIPATION_EXEMPTION,
  REFUND_AMOUNT,
  TOTAL_INCOME,
  TOTAL_LOSS,
  TRADED_SECURITIES_ROW,
} from '../../report-1323/helpers/form-1323-cells.helper.js';
import {
  amountOfForm,
  hasContent,
  type Form1323,
} from '../../report-1323/helpers/form-1323.helper.js';
import type { Report1214IssueProto } from '../types.js';
import { FILE_UNKNOWN_COUNTRY, fileCountryCode } from './report-1214-country-codes.helper.js';

/*
 * The year's form 1323 as the foreign appendix of the form 1214 file: record 2000 with its amounts,
 * and a record 2200 for each income the file asks to split by country. Declaration 832 is derived by
 * the generator from the appendix.
 *
 * TODO(form 1214, foreign appendix): the amounts are those of form 1323, whose assumptions wait for
 * the accountant. Record 2200 asks for the income of each country before deductions, offsets and
 * exemptions, and takes these separately. The form's incomes are before them (Q12 there), so the
 * file states no deductions.
 */

export const REPORT_1214_FOREIGN_APPENDIX_RULES = {
  /** warning: form 1323 is not in the file, as it does not say whether foreign tax was refunded. */
  foreignFormRefundUnanswered: 'accounter.foreignAppendix.refundUnanswered',
  /** warning: form 1323 is not in the file, as an income is of a country that is not known. */
  foreignFormCountryUnknown: 'accounter.foreignAppendix.countryUnknown',
  /** warning: form 1323 is not in the file, as an income is of more countries than it takes. */
  foreignFormTooManyCountries: 'accounter.foreignAppendix.tooManyCountries',
  /** warning: form 1323 is not in the file, as something else the file needs is missing or wrong. */
  foreignFormIncomplete: 'accounter.foreignAppendix.incomplete',
  /** warning: the form in the file is the one computed now, and not a final copy. */
  foreignFormNotFinal: 'accounter.foreignAppendix.notFinal',
} as const;

/** The form 1323 of a year that form 1214 attaches */
export type Report1214ForeignFormSource = {
  /** Whether it is the year's final copy, or the form as computed now */
  isFinal: boolean;
  form: Form1323;
};

/** The fields of the form that are members of record 2000 and not codes of it */
const HEADER_FIELDS: ReadonlySet<string> = new Set([
  OTHER_INCOME,
  OTHER_INCOME_TAX,
  TOTAL_INCOME,
  TOTAL_LOSS,
  PARTICIPATION_EXEMPTION,
  REFUND_AMOUNT,
]);

/** The countries record 2200 has room for */
const MAX_COUNTRIES = 10;
/** The digits an amount has room for, and the letters of the description of other income */
const MAX_AMOUNT = 999_999_999_999;
const MAX_DESCRIPTION = 50;

/** What keeps the form out of the file. Every problem, so that they can be fixed together */
function problemsOf(form: Form1323): { ruleId: string; reason: string }[] {
  const RULES = REPORT_1214_FOREIGN_APPENDIX_RULES;
  const problems: { ruleId: string; reason: string }[] = [];
  const add = (ruleId: string, reason: string) => problems.push({ ruleId, reason });

  if (form.refundDeclared == null) {
    add(RULES.foreignFormRefundUnanswered, describeRefundUnanswered());
  } else if (form.refundDeclared && !amountOfForm(form, REFUND_AMOUNT)) {
    add(RULES.foreignFormIncomplete, describeRefundAmountMissing());
  }
  for (const { field, amount, countries } of form.amounts) {
    const parts = countries.filter(part => part.amount !== 0);
    const unknown = parts.some(({ country }) => fileCountryCode(country) === FILE_UNKNOWN_COUNTRY);
    if (unknown && field !== TRADED_SECURITIES_ROW.income) {
      add(RULES.foreignFormCountryUnknown, describeUnknownCountry(field));
    }
    if (parts.length > MAX_COUNTRIES) {
      add(RULES.foreignFormTooManyCountries, describeTooManyCountries(field, parts.length));
    }
    if ([amount ?? 0, ...parts.map(part => part.amount)].some(isNotWritable)) {
      add(RULES.foreignFormIncomplete, describeWrongAmount(field));
    }
  }
  const description = form.otherIncomeDescription?.trim() ?? '';
  if (amountOfForm(form, OTHER_INCOME) && !description) {
    add(RULES.foreignFormIncomplete, describeDescriptionMissing());
  }
  if (description.length > MAX_DESCRIPTION) {
    add(RULES.foreignFormIncomplete, describeLongDescription(description.length));
  }
  return problems;
}

const isNotWritable = (amount: number) =>
  !Number.isInteger(amount) || amount < 0 || amount > MAX_AMOUNT;

const describeRefundUnanswered = () =>
  'it does not say whether the company received a refund of foreign tax. Answer it on form 1323';
const describeRefundAmountMissing = () =>
  'it declares a refund of foreign tax without its amount. Type the amount on form 1323';
const describeUnknownCountry = (field: string) =>
  `the country of an income in field ${field} is not known. Set the country of the security's issuer, or type the income by country on form 1323`;
const describeTooManyCountries = (field: string, count: number) =>
  `the income in field ${field} is of ${count} countries, and the file has room for ${MAX_COUNTRIES}. Ask the accountant how to state it`;
const describeWrongAmount = (field: string) =>
  `the amount of field ${field} is negative, is not in whole shekels, or is longer than the file allows. Check it on form 1323`;
const describeDescriptionMissing = () =>
  'it has other income without a description. Type the description on form 1323';
const describeLongDescription = (length: number) =>
  `the description of the other income has ${length} characters, and the file has room for ${MAX_DESCRIPTION}. Shorten it on form 1323`;

function appendixOf(form: Form1323, refundDeclared: boolean): ForeignAppendix {
  const amounts: ForeignAppendix['amounts'] = {};
  const countryBreakdown: Partial<Record<CountryBreakdownCode, CountryBreakdown>> = {};
  for (const { field, amount, countries } of form.amounts) {
    if (!amount || HEADER_FIELDS.has(field)) {
      continue;
    }
    // the fields of the form are the codes of the record; a test holds the two lists together
    amounts[field as ForeignAppendixCode] = amount;
    if (countries.length > 0) {
      countryBreakdown[field as CountryBreakdownCode] = {
        countries: countries
          .filter(part => part.amount !== 0)
          .map((part): { country: CountryCode; income: number } => ({
            country: fileCountryCode(part.country),
            income: part.amount,
          })),
      };
    }
  }
  const header = (field: string) => amountOfForm(form, field) || undefined;
  return {
    otherTaxableIncomeDescription: form.otherIncomeDescription?.trim() || undefined,
    otherTaxableIncome: header(OTHER_INCOME),
    foreignTaxPaidOnOtherIncome: header(OTHER_INCOME_TAX),
    totalForeignTaxableIncome: header(TOTAL_INCOME),
    totalForeignLoss: header(TOTAL_LOSS),
    participationExemptionHoldingCompany: header(PARTICIPATION_EXEMPTION),
    taxRefundDeclaration: refundDeclared,
    // an amount without the declaration is of a refund that was not received
    taxRefundDeclarationAmount: refundDeclared ? header(REFUND_AMOUNT) : undefined,
    amounts,
    ...(Object.keys(countryBreakdown).length > 0 && { countryBreakdown }),
  };
}

/**
 * The foreign appendix of the file, and what a reader of the report should know about it. Pure. A
 * form that says nothing is not attached. A form the file cannot take is left out with a warning
 * for each reason, so that the rest of the report can still be made.
 */
export function foreignAppendixOf(
  year: number,
  source: Report1214ForeignFormSource | null,
): { appendix: ForeignAppendix | undefined; issues: Report1214IssueProto[] } {
  if (!source || (!hasContent(source.form) && source.form.refundDeclared !== true)) {
    return { appendix: undefined, issues: [] };
  }
  const { form, isFinal } = source;
  const warning = (ruleId: string, message: string): Report1214IssueProto => ({
    ruleId,
    severity: 'warning',
    path: 'foreignAppendix',
    message,
  });
  const problems = problemsOf(form);
  if (problems.length > 0 || form.refundDeclared == null) {
    return {
      appendix: undefined,
      issues: problems.map(({ ruleId, reason }) =>
        warning(ruleId, `Form 1323 of ${year} is missing from the file of form 1214, as ${reason}`),
      ),
    };
  }
  return {
    appendix: appendixOf(form, form.refundDeclared),
    issues: isFinal
      ? []
      : [
          warning(
            REPORT_1214_FOREIGN_APPENDIX_RULES.foreignFormNotFinal,
            `The file of form 1214 takes form 1323 of ${year} as it is computed now: it is not final, and can still change. Finalize it before filing`,
          ),
        ],
  };
}
