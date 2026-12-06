import { z } from 'zod';
import type {
  McpGetBusinessDetailsQuery,
  McpGetBusinessDetailsQueryVariables,
} from '../gql/index.js';
import { resultEnvelopeDescription, shapeListResult } from './output.js';
import type { ToolDefinition, ToolExecutionContext, ToolResult } from './registry.js';
import { memberBusinessIdsInput, SCOPE_DESCRIPTION_SUFFIX } from './scope-input.js';

/**
 * A business's own details: the identifiers and contact details stored on it and
 * shown on its Contact tab in the app, for the businesses you are a member of and
 * for any directory business (a vendor or client) visible to you.
 *
 * Upstream `businesses(ids)` reads each row as the app does: `address` is the
 * English address, falling back to the Hebrew one when only that is stored, and
 * `email` is the "General Contacts" field, which the app stores comma-separated
 * and this tool splits. A business with nothing stored for a field returns `null`
 * for it; none of these values is derived or looked up elsewhere.
 *
 * Bookkeeping attributes (tax category, sort code, VAT flags, suggestions) are
 * left out: they are what `accounter_list_businesses` and the charge tools are
 * for, and this tool answers "who is this business and how is it reached".
 */

export const GET_BUSINESS_DETAILS_TOOL_NAME = 'accounter_get_business_details';

/** Hard cap on how many businesses one call may name. */
export const MAX_REQUESTED_BUSINESSES = 50;

const getBusinessDetailsInput = z.object({
  memberBusinessIds: memberBusinessIdsInput,
  businessIds: z
    .array(z.string().min(1))
    .min(1)
    .max(MAX_REQUESTED_BUSINESSES)
    .describe(
      'The businesses to read: your own (ids from accounter_list_business_memberships) or any directory business (ids from accounter_list_businesses, or a charge or transaction counterparty).',
    ),
});
type GetBusinessDetailsInput = z.infer<typeof getBusinessDetailsInput>;

const GET_BUSINESS_DETAILS_QUERY = /* GraphQL */ `
  query McpGetBusinessDetails($ids: [UUID!]!) {
    businesses(ids: $ids) {
      __typename
      id
      name
      ownerId
      ... on LtdFinancialEntity {
        hebrewName
        governmentId
        isActive
        country {
          code
          name
        }
        address
        city
        zipCode
        email
        phoneNumber
        website
      }
    }
  }
`;

type RawBusiness = McpGetBusinessDetailsQuery['businesses'][number];

/** The app stores several contact emails in one comma-separated field. */
export function splitContactEmails(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map(email => email.trim())
    .filter(email => email.length > 0);
}

function normalizeBusiness(business: RawBusiness) {
  const ltd = business.__typename === 'LtdFinancialEntity' ? business : null;
  return {
    id: business.id,
    name: business.name,
    hebrewName: ltd?.hebrewName ?? null,
    ownerId: business.ownerId ?? null,
    isActive: ltd?.isActive ?? null,
    governmentId: ltd?.governmentId ?? null,
    country: ltd ? { code: ltd.country.code, name: ltd.country.name } : null,
    address: {
      street: ltd?.address ?? null,
      city: ltd?.city ?? null,
      zipCode: ltd?.zipCode ?? null,
    },
    emails: splitContactEmails(ltd?.email),
    phoneNumber: ltd?.phoneNumber ?? null,
    website: ltd?.website ?? null,
  };
}

async function getBusinessDetailsHandler(
  input: GetBusinessDetailsInput,
  context: ToolExecutionContext,
): Promise<ToolResult> {
  const ids = [...new Set(input.businessIds)];
  const variables: McpGetBusinessDetailsQueryVariables = { ids };
  const data = await context.client.query<McpGetBusinessDetailsQuery>(
    { query: GET_BUSINESS_DETAILS_QUERY, variables },
    context.upstream,
  );

  // Upstream answers in the order asked; keep it, so a caller can zip the result to its input.
  const rows = data.businesses.map(normalizeBusiness);

  return shapeListResult({
    items: rows,
    itemsKey: 'businesses',
    total: rows.length,
    extra: { scope: { memberBusinessIds: context.readScope.memberBusinessIds } },
    summarize: (shown, total) =>
      `${total} business${total === 1 ? '' : 'es'}; showing ${shown}. A field the business has no value for is null (or [] for emails).`,
  });
}

export const getBusinessDetailsTool: ToolDefinition<typeof getBusinessDetailsInput> = {
  name: GET_BUSINESS_DETAILS_TOOL_NAME,
  description:
    'Get the details stored on one or more businesses, as on their Contact tab in the app: name and Hebrew name, `governmentId` (the tax / company number), country, `address` (`street`, `city`, `zipCode`), contact `emails`, `phoneNumber` and `website`. ' +
    'Works for the businesses you are a member of and for any directory business visible to you (a vendor or client). A field with nothing stored is null. ' +
    'An id that does not resolve fails the whole call and is named in the error. For bank account details use `accounter_list_financial_accounts`; for bookkeeping attributes (tax category, client status) use `accounter_list_businesses`. Read-only. ' +
    resultEnvelopeDescription('businesses') +
    ' ' +
    SCOPE_DESCRIPTION_SUFFIX,
  inputSchema: getBusinessDetailsInput,
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  handler: getBusinessDetailsHandler,
};
