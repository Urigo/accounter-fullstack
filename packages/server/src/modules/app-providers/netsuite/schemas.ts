import { z } from 'zod';

/** `POST /services/rest/auth/oauth2/v1/token` */
export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.coerce.number().int().positive(),
});

/**
 * One page of `POST /services/rest/query/v1/suiteql`. SuiteQL returns every value as a string and
 * leaves a column out of a row where its value is null.
 */
export const suiteQlPageSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  hasMore: z.boolean(),
  count: z.number().int(),
  offset: z.number().int(),
  totalResults: z.number().int().optional(),
});

/** A reference to another record, as REST record responses embed it */
const refSchema = z.object({ id: z.string(), refName: z.string().optional() });

/** A line of an expense report, from `GET /record/v1/expenseReport/{id}?expandSubResources=true` */
export const expenseReportLineSchema = z.object({
  line: z.coerce.number().int(),
  expensedate: z.string().optional(),
  category: refSchema.optional(),
  amount: z.number(),
  foreignamount: z.number().optional(),
  currency: refSchema.optional(),
  exchangerate: z.number().optional(),
  memo: z.string().optional(),
  /** the tax code of the line, the tax it takes out of the amount, and the amount with that tax */
  taxCode: refSchema.optional(),
  tax1Amt: z.number().optional(),
  grossAmt: z.number().optional(),
  receipt: z.boolean().optional(),
  isnonreimbursable: z.boolean().optional(),
  /** paid with a corporate card: the company paid, not the employee */
  corporatecreditcard: z.boolean().optional(),
  isBillable: z.boolean().optional(),
  /** the Israeli localization: the Travel Record the line belongs to */
  custcol_il_travel: refSchema.optional(),
  /** the Israeli localization: the account the non-deductible part is posted to */
  custcol_nondeductible_account: refSchema.optional(),
});

export const expenseReportRecordSchema = z.object({
  id: z.string(),
  expense: z.object({ items: z.array(expenseReportLineSchema) }).optional(),
});

/** What a field can be set to, from a request that accepts `type=select-options` */
export const selectOptionsSchema = z.object({
  _selectOptions: z.object({
    items: z.array(z.object({ id: z.coerce.string(), refName: z.string() })),
  }),
});

/** The id of a record read by its external id */
export const recordRefSchema = z.object({ id: z.string() });

/** The body NetSuite answers an error with (RFC 9457 problem details plus `o:errorDetails`) */
export const errorResponseSchema = z.object({
  title: z.string().optional(),
  status: z.number().optional(),
  'o:errorDetails': z
    .array(z.object({ detail: z.string().optional(), 'o:errorCode': z.string().optional() }))
    .optional(),
});

export type SuiteQlRow = Record<string, unknown>;
export type SelectOption = z.infer<typeof selectOptionsSchema>['_selectOptions']['items'][number];
export type ExpenseReportLine = z.infer<typeof expenseReportLineSchema>;
export type ExpenseReportRecord = z.infer<typeof expenseReportRecordSchema>;
