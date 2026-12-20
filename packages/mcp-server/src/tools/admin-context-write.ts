import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import type { McpUpdateAdminContextMutation } from '../gql/index.js';
import { UpstreamError } from '../upstream/graphql-client.js';
import { parseCalendarDate, TIMELESS_DATE } from './dates.js';
import { CURRENCIES } from './documents-edit-write.js';
import { shapeWriteResult, writeResultDescription } from './output.js';
import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolObservation,
  ToolResult,
} from './registry.js';
import { WRITE_SCOPE_DESCRIPTION_SUFFIX, writeTargetBusinessIdInput } from './scope-input.js';

/**
 * Write tool: set fields of the business's admin context — the configuration that tells the
 * ledger which businesses and tax categories play which role (the VAT authority, the bank whose
 * fees a charge carries, the tax category fees are booked to, …).
 *
 * A new account source needs its business set here before its rows book correctly: the Payoneer
 * import, for one, takes its fee rows' counterparty from `payoneerBusinessId`, and the ledger
 * counts the bank, card and wallet businesses set here (Payoneer among them) as the business's
 * own internal wallets. No UI page edits most of these fields, so without this tool they could
 * only be set through GraphQL.
 *
 * The input mirrors upstream `AdminContextInput` field for field, except:
 *
 * - `ownerId`: upstream ignores it and updates the business the request is scoped to — the
 *   write target.
 * - `foreignSecuritiesBusinessId` and `foreignSecuritiesFeesCategoryId`: deprecated upstream in
 *   favour of `updateSecuritiesContext`, which the securities settings own.
 * - `ledgerLock`: upstream refuses it here. The lock date moves only through `lockLedgerRecords`
 *   and `unlockLedger`, which check the direction and write an audit log entry.
 * - `taxPayableAccountIds`: a list, which replaces the whole stored list and goes back to the
 *   default with an empty one. This tool takes single ids it never clears, so the list is left to
 *   the native `accounter_mutate` tool.
 *
 * Facts read off `updateAdminContext` that shape it:
 *
 * - Only a `business_owner` may call it (`@requiresRole`), unlike the other write mutations, so
 *   the tool gates on that role alone.
 * - Every column is written as `COALESCE($new, column)`: an absent field keeps its value and no
 *   field can be cleared — the tool therefore exposes no `null`.
 * - It is one `UPDATE` of the business's row, so resending the same call converges.
 */

export const UPDATE_ADMIN_CONTEXT_TOOL_NAME = 'accounter_update_admin_context';

/** `AdminContextInput` fields holding a business id; each reads back as the field minus `Id`. */
export const ADMIN_CONTEXT_BUSINESS_FIELDS = [
  'vatBusinessId',
  'taxBusinessId',
  'socialSecurityBusinessId',
  'batchedEmployeesBusinessId',
  'batchedFundsBusinessId',
  'taxDeductionsBusinessId',
  'poalimBusinessId',
  'discountBusinessId',
  'otsarHahayalBusinessId',
  'isracardBusinessId',
  'amexBusinessId',
  'calBusinessId',
  'otsarHahayalCreditCardBusinessId',
  'etanaBusinessId',
  'payoneerBusinessId',
  'krakenBusinessId',
  'etherscanBusinessId',
  'swiftBusinessId',
  'bankDepositBusinessId',
  'dividendWithholdingTaxBusinessId',
] as const;

/** `AdminContextInput` fields holding a tax category id; each reads back as the field minus `Id`. */
export const ADMIN_CONTEXT_TAX_CATEGORY_FIELDS = [
  'defaultTaxCategoryId',
  'inputVatTaxCategoryId',
  'outputVatTaxCategoryId',
  'propertyOutputVatTaxCategoryId',
  'taxExpensesTaxCategoryId',
  'deferredTaxAssetTaxCategoryId',
  'deferredTaxExpensesTaxCategoryId',
  'exchangeRateTaxCategoryId',
  'incomeExchangeRateTaxCategoryId',
  'exchangeRateRevaluationTaxCategoryId',
  'feeTaxCategoryId',
  'generalFeeTaxCategoryId',
  'fineTaxCategoryId',
  'untaxableGiftsTaxCategoryId',
  'balanceCancellationTaxCategoryId',
  'developmentForeignTaxCategoryId',
  'developmentLocalTaxCategoryId',
  'accumulatedDepreciationTaxCategoryId',
  'rndDepreciationExpensesTaxCategoryId',
  'gnmDepreciationExpensesTaxCategoryId',
  'marketingDepreciationExpensesTaxCategoryId',
  'depreciationDisposalGainTaxCategoryId',
  'depreciationDisposalLossTaxCategoryId',
  'depreciationCorrectionTaxCategoryId',
  'bankDepositInterestIncomeTaxCategoryId',
  'bankDepositWithholdingTaxCategoryId',
  'businessTripTaxCategoryId',
  'expensesToPayTaxCategoryId',
  'expensesInAdvanceTaxCategoryId',
  'incomeToCollectTaxCategoryId',
  'incomeInAdvanceTaxCategoryId',
  'zkufotExpensesTaxCategoryId',
  'zkufotIncomeTaxCategoryId',
  'socialSecurityExpensesTaxCategoryId',
  'salaryExpensesTaxCategoryId',
  'trainingFundExpensesTaxCategoryId',
  'pensionFundExpensesTaxCategoryId',
  'compensationFundExpensesTaxCategoryId',
  'recoveryReserveExpensesTaxCategoryId',
  'recoveryReserveTaxCategoryId',
  'vacationReserveExpensesTaxCategoryId',
  'vacationReserveTaxCategoryId',
  'dividendTaxCategoryId',
  'salaryExcessExpensesTaxCategoryId',
] as const;

/** `AdminContextInput` fields holding a tag id; each reads back as the field minus `Id`. */
export const ADMIN_CONTEXT_TAG_FIELDS = ['businessTripTagId'] as const;

/** `AdminContextInput` fields holding a plain value; each reads back under the same name. */
export const ADMIN_CONTEXT_VALUE_FIELDS = [
  'defaultLocalCurrency',
  'defaultForeignCurrency',
  'locality',
  'dateEstablished',
  'initialAccounterYear',
  'vacationReserveDivisorFiveDayWeek',
  'vacationReserveDivisorSixDayWeek',
  'vacationReserveEmployerCostRate',
  'vacationReserveIncludeEmployerCosts',
] as const;

/** `AdminContextInput` fields the tool leaves out; see the module comment for why. */
export const ADMIN_CONTEXT_OMITTED_FIELDS = [
  'ownerId',
  'foreignSecuritiesBusinessId',
  'foreignSecuritiesFeesCategoryId',
  'ledgerLock',
  'taxPayableAccountIds',
] as const;

type EntityField =
  | (typeof ADMIN_CONTEXT_BUSINESS_FIELDS)[number]
  | (typeof ADMIN_CONTEXT_TAX_CATEGORY_FIELDS)[number]
  | (typeof ADMIN_CONTEXT_TAG_FIELDS)[number];
type ValueField = (typeof ADMIN_CONTEXT_VALUE_FIELDS)[number];
type AdminContextField = EntityField | ValueField;

const idField = (what: string, lookup: string) =>
  z.string().min(1).optional().describe(`${what} id (${lookup}).`);

const calendarDate = TIMELESS_DATE.refine(value => parseCalendarDate(value) !== null, {
  message: 'must be a real calendar date',
});

const entityShape = Object.fromEntries([
  ...ADMIN_CONTEXT_BUSINESS_FIELDS.map(field => [
    field,
    idField('Business', 'accounter_list_businesses'),
  ]),
  ...ADMIN_CONTEXT_TAX_CATEGORY_FIELDS.map(field => [
    field,
    idField('Tax category', 'accounter_list_tax_categories'),
  ]),
  ...ADMIN_CONTEXT_TAG_FIELDS.map(field => [field, idField('Tag', 'accounter_list_tags')]),
]) as Record<EntityField, z.ZodOptional<z.ZodString>>;

const updateAdminContextInput = z.object({
  memberBusinessId: writeTargetBusinessIdInput,
  ...entityShape,
  defaultLocalCurrency: z
    .enum(CURRENCIES)
    .optional()
    .describe('The business’s local (reporting) currency.'),
  defaultForeignCurrency: z
    .enum(CURRENCIES)
    .optional()
    .describe('The fiat currency crypto amounts are converted to.'),
  locality: z.string().min(1).max(10).optional().describe('The locality code, e.g. "ISR".'),
  dateEstablished: calendarDate
    .optional()
    .describe(
      'YYYY-MM-DD the business started. The same date as the admin business registration date: setting one sets the other.',
    ),
  initialAccounterYear: z
    .number()
    .int()
    .min(1900)
    .max(2200)
    .optional()
    .describe('The first year the business’s books are kept in Accounter.'),
  vacationReserveDivisorFiveDayWeek: z
    .number()
    .min(1)
    .max(31)
    .optional()
    .describe(
      'Working days in a month the vacation reserve divides a monthly wage by, for a 5-day week (21.67 when never set).',
    ),
  vacationReserveDivisorSixDayWeek: z
    .number()
    .min(1)
    .max(31)
    .optional()
    .describe(
      'Working days in a month the vacation reserve divides a monthly wage by, for a 6-day week (25 when never set).',
    ),
  vacationReserveEmployerCostRate: z
    .number()
    .min(0)
    .max(100)
    .optional()
    .describe(
      'A flat employer cost rate for the vacation reserve, in percent of the vacation pay, for every employee. Used only when vacationReserveIncludeEmployerCosts is on; 0 or never set: each employee’s rate is derived from their December salary record.',
    ),
  vacationReserveIncludeEmployerCosts: z
    .boolean()
    .optional()
    .describe(
      'Add the employer costs on vacation pay (Bituach Leumi, pension, severance, training fund) to the vacation reserve. Off by default: the reserve is the vacation pay only.',
    ),
});
type UpdateAdminContextInput = z.infer<typeof updateAdminContextInput>;

const ALL_FIELDS: readonly AdminContextField[] = [
  ...ADMIN_CONTEXT_BUSINESS_FIELDS,
  ...ADMIN_CONTEXT_TAX_CATEGORY_FIELDS,
  ...ADMIN_CONTEXT_TAG_FIELDS,
  ...ADMIN_CONTEXT_VALUE_FIELDS,
];
const ENTITY_FIELDS = new Set<string>([
  ...ADMIN_CONTEXT_BUSINESS_FIELDS,
  ...ADMIN_CONTEXT_TAX_CATEGORY_FIELDS,
  ...ADMIN_CONTEXT_TAG_FIELDS,
]);

/**
 * Every field the update can set, read back off its result. Written out in full because codegen
 * reads the document statically; `schema-contract.test.ts` checks it covers every input field.
 */
export const UPDATE_ADMIN_CONTEXT_MUTATION = /* GraphQL */ `
  mutation McpUpdateAdminContext($context: AdminContextInput!) {
    updateAdminContext(context: $context) {
      id
      ownerId
      defaultLocalCurrency
      defaultForeignCurrency
      locality
      dateEstablished
      initialAccounterYear
      vacationReserveDivisorFiveDayWeek
      vacationReserveDivisorSixDayWeek
      vacationReserveEmployerCostRate
      vacationReserveIncludeEmployerCosts
      vatBusiness {
        id
        name
      }
      taxBusiness {
        id
        name
      }
      socialSecurityBusiness {
        id
        name
      }
      batchedEmployeesBusiness {
        id
        name
      }
      batchedFundsBusiness {
        id
        name
      }
      taxDeductionsBusiness {
        id
        name
      }
      poalimBusiness {
        id
        name
      }
      discountBusiness {
        id
        name
      }
      otsarHahayalBusiness {
        id
        name
      }
      isracardBusiness {
        id
        name
      }
      amexBusiness {
        id
        name
      }
      calBusiness {
        id
        name
      }
      otsarHahayalCreditCardBusiness {
        id
        name
      }
      etanaBusiness {
        id
        name
      }
      payoneerBusiness {
        id
        name
      }
      krakenBusiness {
        id
        name
      }
      etherscanBusiness {
        id
        name
      }
      swiftBusiness {
        id
        name
      }
      bankDepositBusiness {
        id
        name
      }
      dividendWithholdingTaxBusiness {
        id
        name
      }
      defaultTaxCategory {
        id
        name
      }
      inputVatTaxCategory {
        id
        name
      }
      outputVatTaxCategory {
        id
        name
      }
      propertyOutputVatTaxCategory {
        id
        name
      }
      taxExpensesTaxCategory {
        id
        name
      }
      deferredTaxAssetTaxCategory {
        id
        name
      }
      deferredTaxExpensesTaxCategory {
        id
        name
      }
      exchangeRateTaxCategory {
        id
        name
      }
      incomeExchangeRateTaxCategory {
        id
        name
      }
      exchangeRateRevaluationTaxCategory {
        id
        name
      }
      feeTaxCategory {
        id
        name
      }
      generalFeeTaxCategory {
        id
        name
      }
      fineTaxCategory {
        id
        name
      }
      untaxableGiftsTaxCategory {
        id
        name
      }
      balanceCancellationTaxCategory {
        id
        name
      }
      developmentForeignTaxCategory {
        id
        name
      }
      developmentLocalTaxCategory {
        id
        name
      }
      accumulatedDepreciationTaxCategory {
        id
        name
      }
      rndDepreciationExpensesTaxCategory {
        id
        name
      }
      gnmDepreciationExpensesTaxCategory {
        id
        name
      }
      marketingDepreciationExpensesTaxCategory {
        id
        name
      }
      depreciationDisposalGainTaxCategory {
        id
        name
      }
      depreciationDisposalLossTaxCategory {
        id
        name
      }
      depreciationCorrectionTaxCategory {
        id
        name
      }
      bankDepositInterestIncomeTaxCategory {
        id
        name
      }
      bankDepositWithholdingTaxCategory {
        id
        name
      }
      businessTripTaxCategory {
        id
        name
      }
      expensesToPayTaxCategory {
        id
        name
      }
      expensesInAdvanceTaxCategory {
        id
        name
      }
      incomeToCollectTaxCategory {
        id
        name
      }
      incomeInAdvanceTaxCategory {
        id
        name
      }
      zkufotExpensesTaxCategory {
        id
        name
      }
      zkufotIncomeTaxCategory {
        id
        name
      }
      socialSecurityExpensesTaxCategory {
        id
        name
      }
      salaryExpensesTaxCategory {
        id
        name
      }
      trainingFundExpensesTaxCategory {
        id
        name
      }
      pensionFundExpensesTaxCategory {
        id
        name
      }
      compensationFundExpensesTaxCategory {
        id
        name
      }
      recoveryReserveExpensesTaxCategory {
        id
        name
      }
      recoveryReserveTaxCategory {
        id
        name
      }
      vacationReserveExpensesTaxCategory {
        id
        name
      }
      vacationReserveTaxCategory {
        id
        name
      }
      dividendTaxCategory {
        id
        name
      }
      salaryExcessExpensesTaxCategory {
        id
        name
      }
      businessTripTag {
        id
        name
      }
    }
  }
`;

/** The input fields the caller set, in the order the tool lists them. */
function setFieldsOf(input: UpdateAdminContextInput): AdminContextField[] {
  return ALL_FIELDS.filter(field => input[field] !== undefined);
}

/** Where an input field reads back on `AdminContextInfo`: `payoneerBusinessId` → `payoneerBusiness`. */
export function adminContextOutputField(field: string): string {
  return ENTITY_FIELDS.has(field) ? field.replace(/Id$/, '') : field;
}

async function updateAdminContextHandler(
  input: UpdateAdminContextInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const setFields = setFieldsOf(input);
  if (setFields.length === 0) {
    throw new ToolInputError('Nothing to update', [
      { path: 'memberBusinessId', message: 'pass at least one admin context field to set' },
    ]);
  }

  // The single-write-target policy rule guarantees exactly one id here. Upstream ignores it
  // (it updates the scoped business) but the input requires it.
  const ownerId = context.readScope.memberBusinessIds[0];
  const upstreamContext: Record<string, unknown> = { ownerId };
  for (const field of setFields) upstreamContext[field] = input[field];

  const data = await context.client.mutate<McpUpdateAdminContextMutation>(
    { query: UPDATE_ADMIN_CONTEXT_MUTATION, variables: { context: upstreamContext } },
    context.upstream,
  );
  const result = data.updateAdminContext as Record<string, unknown> | null | undefined;
  if (!result) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Admin context update failed', false);
  }

  const fields = setFields.map(field => {
    const value = result[adminContextOutputField(field)];
    if (!ENTITY_FIELDS.has(field)) return { field, value: value ?? null };
    const entity = value as { id: string; name: string } | null | undefined;
    return { field, value: entity ? { id: entity.id, name: entity.name } : null };
  });

  return shapeWriteResult({
    action: 'update_admin_context',
    outcome: {
      ownerId: result.ownerId ?? ownerId,
      updatedFields: setFields,
      scope: { memberBusinessIds: context.readScope.memberBusinessIds },
    },
    items: { key: 'fields', values: fields },
    summary: `Updated ${setFields.length} admin context field(s): ${setFields.join(', ')}.`,
  });
}

function observe(input: UpdateAdminContextInput): ToolObservation {
  const setFields = setFieldsOf(input);
  return {
    fields: {
      updatedFieldCount: setFields.length,
    },
  };
}

export const updateAdminContextTool: ToolDefinition<typeof updateAdminContextInput> = {
  name: UPDATE_ADMIN_CONTEXT_TOOL_NAME,
  description:
    'Set fields of the business’s admin context: which businesses and tax categories the ledger ' +
    'uses for each role — e.g. `payoneerBusinessId` (the counterparty of Payoneer fee rows), ' +
    'the bank, card and wallet businesses (`poalimBusinessId`, `isracardBusinessId`, ' +
    '`etanaBusinessId`, `krakenBusinessId`, …: the ledger treats these as the business’s own ' +
    'internal wallets), `swiftBusinessId`, `vatBusinessId`, `feeTaxCategoryId`, the VAT, ' +
    'exchange rate, depreciation, salary and reserve tax categories, `businessTripTagId` — plus ' +
    '`defaultLocalCurrency`, `defaultForeignCurrency`, `locality`, ' +
    '`dateEstablished`, `initialAccounterYear` and the vacation reserve settings ' +
    '(`vacationReserveDivisorFiveDayWeek`, `vacationReserveDivisorSixDayWeek`, ' +
    '`vacationReserveEmployerCostRate`, `vacationReserveIncludeEmployerCosts`). Ids come from `accounter_list_businesses`, ' +
    '`accounter_list_tax_categories` and `accounter_list_tags`. Only the fields you pass change; ' +
    'no field can be cleared through this tool. The ledger lock date is not set here. Requires the `business_owner` role. Resending the same call is ' +
    'safe. Each row under `fields` is `{ field, value }` for a field you set, read back after ' +
    'the update (`value` is `{ id, name }` for an id field), alongside `ownerId` and ' +
    '`updatedFields`. ' +
    writeResultDescription('fields') +
    ' ' +
    WRITE_SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: updateAdminContextInput,
  policy: {
    // Upstream `updateAdminContext` is `@requiresRole(role: "business_owner")`; an accountant
    // would only reach a refusal there.
    requiredRoles: ['business_owner'],
    requiresBusinessScope: true,
    dataClassification: 'business',
    mutating: true,
  },
  handler: updateAdminContextHandler,
  observe,
};
