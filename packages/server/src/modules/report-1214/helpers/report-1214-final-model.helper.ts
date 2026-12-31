import { GraphQLError } from 'graphql';
import { z } from 'zod';
import type { Report1214Input } from '@accounter/opcn1214-generator';
import type { Report1214CompanyDetails } from '../../../__generated__/types.js';
import type { Report1214DeclarationDefaultsProto, Report1214ProfileProto } from '../types.js';

/**
 * All the data of a form 1214 that was finalized, stored as JSON. A stored copy outlives the code
 * that wrote it, so it is read through a schema: a field a later version adds gets a default here,
 * and a copy this code cannot read is refused rather than shown half empty.
 */

const object = <T extends object>() =>
  z.custom<T>(value => typeof value === 'object' && value !== null && !Array.isArray(value));
const objects = <T extends object>() => z.array(object<T>());

const salary = z.object({ salaryMonths1To9: z.number(), salaryMonths10To12: z.number() });

const shareholder = z.object({
  id: z.string(),
  ownerId: z.string(),
  year: z.number(),
  businessId: z.string().nullable(),
  idNumber: z.string(),
  fullName: z.string(),
  isControllingShareholder: z.boolean(),
  dividendRightsPercent: z.number().nullable(),
  votingRightsPercent: z.number().nullable(),
  otherRightsPercent: z.number().nullable(),
  isMaterialShareholder: z.boolean().nullable(),
  salaryMonths1To9: z.number().nullable(),
  salaryMonths10To12: z.number().nullable(),
  otherPayments: z.number().nullable(),
  sortOrder: z.number(),
  payrollSalary: salary.nullable(),
});

const profile = z.object({
  ownerId: z.string(),
  year: z.number(),
  company: object<Report1214ProfileProto['company']>(),
  declarations: object<Report1214ProfileProto['declarations']>(),
  preparer: object<Report1214ProfileProto['preparer']>(),
  attachments: object<Report1214ProfileProto['attachments']>(),
  bankAccount: object<Report1214ProfileProto['bankAccount']>(),
  otherTaxableIncome: object<Report1214ProfileProto['otherTaxableIncome']>(),
  capitalGainsSummary: object<Report1214ProfileProto['capitalGainsSummary']>(),
  qualifyingCompany: object<Report1214ProfileProto['qualifyingCompany']>(),
  relatedCompanies: objects<Report1214ProfileProto['relatedCompanies'][number]>(),
  rdInvestments: objects<Report1214ProfileProto['rdInvestments'][number]>(),
  amountOverrides: object<Report1214ProfileProto['amountOverrides']>(),
  updatedAt: z.coerce.date().nullable(),
});

const issue = z.object({
  ruleId: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  path: z.string(),
  code: z.string().optional(),
  recordType: z.string().optional(),
  recordIndex: z.number().optional(),
  specRef: z.object({ page: z.number(), note: z.string().optional() }).optional(),
});

const finalModel = z.object({
  version: z.literal(1),
  /** What the file was generated from */
  input: object<Report1214Input>(),
  profile,
  shareholders: z.array(shareholder),
  companyDbValues: object<Report1214CompanyDetails>(),
  declarationDefaults: object<Report1214DeclarationDefaultsProto>(),
  form6111TurnoverThreshold: z.number().nullable(),
  amounts: z.array(
    z.object({
      code: z.string(),
      amount: z.number(),
      source: z.enum(['COMPUTED', 'OVERRIDE', 'REGIME', 'DEFAULT']),
      computedAmount: z.number().nullable(),
      defaultAmount: z.number().nullable(),
      label: z.string().nullable(),
    }),
  ),
  cells: z.array(
    z.object({
      cellId: z.string(),
      value: z.string().nullable(),
      computed: z.string().nullable(),
      typed: z.boolean(),
    }),
  ),
  /** The findings that did not keep the form from being finalized */
  warnings: z.array(issue),
  fileWarnings: z.array(issue),
  omittedZeroCodes: z.array(
    z.object({ record: z.string(), recordIndex: z.number(), code: z.string() }),
  ),
});

export type Report1214FinalModel = z.infer<typeof finalModel>;

/** The stored data, or null, with the reason in the log, when this code cannot read it */
function parseFinalModel(stored: unknown, year: number): Report1214FinalModel | null {
  const result = finalModel.safeParse(stored);
  if (!result.success) {
    // the paths only: the values are the company's
    console.error(
      `The final form 1214 of ${year} cannot be read:`,
      result.error.issues.map(({ path }) => path.join('.')).join(', '),
    );
    return null;
  }
  return result.data;
}

/** Reads the data of a stored final copy, and refuses one that this code cannot read */
export function readReport1214FinalModel(stored: unknown, year: number): Report1214FinalModel {
  const model = parseFinalModel(stored, year);
  if (!model) {
    throw new GraphQLError(
      `The final copy of form 1214 of ${year} cannot be read. Nothing was changed in it; contact support`,
    );
  }
  return model;
}

/** Refuses to store data that could not be read back: a final copy can never be replaced */
export function assertReport1214FinalModelReadable(
  model: Report1214FinalModel,
  year: number,
): void {
  if (!parseFinalModel(JSON.parse(JSON.stringify(model)), year)) {
    throw new GraphQLError(
      `The data of form 1214 of ${year} could not be read back, so the form was not made final. Contact support`,
    );
  }
}
