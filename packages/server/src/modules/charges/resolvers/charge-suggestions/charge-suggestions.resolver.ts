import { GraphQLError } from 'graphql';
import type {
  ChargeResolvers,
  Maybe,
  Resolver,
  ResolversParentTypes,
  ResolversTypes,
} from '../../../../__generated__/types.js';
import { ChargeTypeEnum } from '../../../../shared/enums.js';
import { errorSimplifier } from '../../../../shared/errors.js';
import {
  addMonthsToTimelessDate,
  timelessDateToUtcDate,
  todayTimelessDate,
} from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import {
  suggestionDataSchema,
  type SuggestionData,
} from '../../../financial-entities/helpers/business-suggestion-data-schema.helper.js';
import { getParsedSuggestionData } from '../../../financial-entities/helpers/parsed-suggestion-data.helper.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { loadSuggestionTags } from '../../../tags/helpers/suggestion-tags.helper.js';
import { ChargeTagsProvider } from '../../../tags/providers/charge-tags.provider.js';
import { TagsProvider } from '../../../tags/providers/tags.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { suggestTransactionBusinessId } from '../../../transactions/resolvers/transaction-suggestions.resolver.js';
import { getChargeType } from '../../helpers/charge-type.js';
import { calculateTotalAmount, getChargeBusinesses } from '../../helpers/common.helper.js';
import { filterSimilarCharges } from '../../helpers/similar-charges.helper.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import type { ChargesModule, IGetChargesByIdsResult } from '../../types.js';
import { missingConversionInfoSuggestions } from './conversion-suggeestions.resolver.js';
import { missingMonthlyVatInfoSuggestions } from './monthly-vat-suggestions.resolver.js';

export type Suggestion = Awaited<ResolversTypes['ChargeSuggestions']>;

/** The tenant's previous month as `MM` or its full name, for suggested descriptions. */
function previousTenantMonthName(month: '2-digit' | 'long'): string {
  const previousMonth = addMonthsToTimelessDate(todayTimelessDate(), -1);
  // a UTC-midnight `Date` of that day, formatted in UTC: the same calendar month
  return timelessDateToUtcDate(previousMonth).toLocaleString('default', { month, timeZone: 'UTC' });
}

type PhraseSuggestion = Pick<SuggestionData, 'description' | 'tags'>;
type AllBusinesses = Awaited<ReturnType<BusinessesProvider['getBusinessSuggestionData']>>;

// Keyed by the request's cached business list, so the phrase table is built once per request
// rather than once per charge (thousands of businesses carry suggestion data).
const phraseSuggestionsByBusinesses = new WeakMap<
  AllBusinesses,
  [phrase: string, suggestion: PhraseSuggestion][]
>();

/**
 * Every suggestion phrase of every business, with that business's suggestion. A phrase two
 * businesses share goes to the later one. Only the description and the raw tag references are
 * kept: tags are looked up once a phrase matches, for that one suggestion.
 */
export function getPhraseSuggestions(
  businesses: AllBusinesses,
): [phrase: string, suggestion: PhraseSuggestion][] {
  const cached = phraseSuggestionsByBusinesses.get(businesses);
  if (cached) {
    return cached;
  }
  const suggestionByPhrase: Record<string, PhraseSuggestion> = {};
  for (const { businessId, result } of getParsedSuggestionData(businesses)) {
    if (!result.success) {
      console.error('Failed to parse suggestion data for business', {
        businessId,
        error: result.error,
      });
      continue;
    }
    const suggestionData = result.data;
    for (const phrase of suggestionData.phrases ?? []) {
      suggestionByPhrase[phrase] = {
        description: suggestionData.description,
        tags: suggestionData.tags,
      };
    }
  }
  const suggestions = Object.entries(suggestionByPhrase);
  phraseSuggestionsByBusinesses.set(businesses, suggestions);
  return suggestions;
}

const missingInfoSuggestions: Resolver<
  Maybe<Suggestion>,
  ResolversParentTypes['Charge'],
  GraphQLModules.Context
> = async (DbCharge, _, context, __) => {
  try {
    const { injector } = context;
    const {
      financialAccounts: {
        poalimBusinessId,
        etherScanBusinessId,
        krakenBusinessId,
        etanaBusinessId,
        payoneerBusinessId,
      },
      defaultLocalCurrency,
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

    const [chargeType, tags] = await Promise.all([
      getChargeType(DbCharge, injector),
      injector.get(ChargeTagsProvider).getTagsByChargeIDLoader.load(DbCharge.id),
    ]);

    // if all required fields are filled, no need for suggestions
    if (!!tags.length && !!DbCharge.user_description?.trim()) {
      return null;
    }

    if (chargeType === ChargeTypeEnum.Conversion) {
      return missingConversionInfoSuggestions(DbCharge, _, context, __);
    }

    if (chargeType === ChargeTypeEnum.MonthlyVat && !DbCharge.user_description?.trim()) {
      const suggestion = await missingMonthlyVatInfoSuggestions(DbCharge, _, context, __);
      if (suggestion) {
        return suggestion;
      }
    }

    const [formattedAmount, { allBusinessIds, mainBusinessId }] = await Promise.all([
      calculateTotalAmount(DbCharge, injector, defaultLocalCurrency),
      getChargeBusinesses(DbCharge, injector),
    ]);

    const chargeAmount = formattedAmount?.raw ?? 0;

    // if charge has a businesses, use it's suggestion data
    if (mainBusinessId) {
      const business = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(mainBusinessId);
      if (business?.suggestion_data) {
        const {
          data: suggestionData,
          error,
          success,
        } = suggestionDataSchema.safeParse(business.suggestion_data);
        if (!success) {
          console.error('Failed to parse suggestion data for business', {
            businessId: business.id,
            error,
          });
          throw new GraphQLError('Failed to parse suggestion data for business');
        }

        return {
          description: suggestionData.description,
          tags: await loadSuggestionTags(suggestionData.tags, injector),
        };
      }
    }

    if (allBusinessIds.length > 1) {
      const isKrakenIncluded = krakenBusinessId && allBusinessIds.includes(krakenBusinessId);
      const isEtherscanIncluded =
        etherScanBusinessId && allBusinessIds.includes(etherScanBusinessId);
      const isEtanaIncluded = etanaBusinessId && allBusinessIds.includes(etanaBusinessId);
      const isPoalimIncluded = poalimBusinessId && allBusinessIds.includes(poalimBusinessId);
      const isPayoneerIncluded = payoneerBusinessId && allBusinessIds.includes(payoneerBusinessId);

      if (isKrakenIncluded && isEtherscanIncluded) {
        return {
          description: 'Etherscan to Kraken transfer',
          tags: await injector
            .get(TagsProvider)
            .getTagByNameLoader.load('financial')
            .then(res => (res ? [res] : [])),
        };
      }
      if (isKrakenIncluded && isEtanaIncluded) {
        return {
          description: 'Kraken to Etana transfer',
          tags: await injector
            .get(TagsProvider)
            .getTagByNameLoader.load('financial')
            .then(res => (res ? [res] : [])),
        };
      }
      if (isPoalimIncluded && isEtanaIncluded) {
        return {
          description: 'Etana to Poalim transfer',
          tags: await injector
            .get(TagsProvider)
            .getTagByNameLoader.load('financial')
            .then(res => (res ? [res] : [])),
        };
      }
      if (isPoalimIncluded && isPayoneerIncluded) {
        return {
          description: 'Payoneer to Poalim transfer',
          tags: await injector
            .get(TagsProvider)
            .getTagByNameLoader.load('financial')
            .then(res => (res ? [res] : [])),
        };
      }
    }

    const suggestions = getPhraseSuggestions(
      await injector.get(BusinessesProvider).getBusinessSuggestionData(),
    );

    const transactions = await injector
      .get(TransactionsProvider)
      .transactionsByChargeIDLoader.load(DbCharge.id);
    const description = transactions.map(t => t.source_description).join(' ');

    for (const [phrase, suggestion] of suggestions) {
      if (description.includes(phrase)) {
        return {
          description: suggestion.description,
          tags: await loadSuggestionTags(suggestion.tags, injector),
        };
      }
    }

    if (
      description.includes('ע\' העברת מט"ח') ||
      (description.includes('העברת מט"ח') && Math.abs(chargeAmount) < 400) ||
      (description.includes('מטח') && Math.abs(chargeAmount) < 400) ||
      description.includes('F.C.COM') ||
      description.includes('ע.מפעולות-ישיר') ||
      description.includes('ריבית חובה') ||
      description.includes('FEE')
    ) {
      const sourceTransaction =
        transactions.length === 0
          ? 'Missing'
          : transactions.length === 1
            ? transactions[0].source_reference
            : `['${transactions.map(t => t.source_reference).join("','")}']`;
      return {
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('financial')
          .then(res => (res ? [res] : [])),
        description: `Fees for source transaction=${sourceTransaction}`,
      };
    }
    if (description.includes('דותן שמחה') || description.includes('שמחה דותן')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `${previousMonth}/2022 Salary`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('גולדשטין אורי')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `${previousMonth}/2022 Salary`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('גרדוש')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `${previousMonth}/2022 Salary`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('תובל')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `${previousMonth}/2022 Salary`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('מנורה מבטחים פנס')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Pension ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('פניקס אקסלנס')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Training Fund ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('מיטב דש גמל ופנס')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Pension ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('מגדל מקפת')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Pension ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('מגדל השתלמות')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Training Fund ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('ביטוח לאומי')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Social Security Deductions for Salaries ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('LANCE GLOBAL')) {
      const previousMonth = previousTenantMonthName('long');
      return {
        description: `The Guild Enterprise Support - ${previousMonth} 2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (
      (description.includes('העברת מט"ח') &&
        (description.includes('fbv') || description.includes('fv'))) ||
      description.includes('kamil kisiela')
    ) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Software Development and Consulting ${previousMonth}/23`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('slava')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Web Development Services ${previousMonth}/23`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('COURIER PLUS INC')) {
      const previousMonth = previousTenantMonthName('long');
      return {
        description: `GraphQL Hive Enterprise License - ${previousMonth} 2023`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('GOBRANDS')) {
      const previousMonth = previousTenantMonthName('long');
      return {
        description: `GraphQL Hive Enterprise License - ${previousMonth} 2023`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('MEDIC FIRST AI')) {
      const previousMonth = previousTenantMonthName('long');
      return {
        description: `GraphQL Hive Enterprise License - ${previousMonth} 2023`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('מס הכנסה')) {
      const flag = description.includes('מס הכנסה ני');
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
        description: flag
          ? `Tax for employees for ${previousMonth}/2022`
          : `Advance Tax for ${previousMonth}/2022`,
      };
    }
    if (description.includes('המכס ומעמ-גביי תשלום') || description.includes('CUSTOM + V.A.T')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `VAT for ${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('חניון')) {
      return {
        description: 'Parking',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('transportation')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('GITHUB')) {
      const suggested = {
        description: 'GitHub Actions',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
      if (chargeAmount <= -2000) {
        suggested.description = 'Monthly Sponsor for Benjie, Code-Hex, hayes';
      } else if (chargeAmount <= -1000) {
        suggested.description = 'Monthly Sponsor for Andarist, warrenday';
      } else {
        suggested.description = 'GitHub Actions';
      }
      return suggested;
    }
    if (chargeAmount === -4329) {
      return {
        description: 'Office rent',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('APPLE COM BILL/ITUNES.COM')) {
      const flag = chargeAmount === -109.9;
      return {
        taxCategory: 'אתר',
        beneficiaaries: [], // NOTE: used to be ' '
        description: flag ? 'LinkedIn' : 'Apple Services',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load(flag ? 'business' : 'computer')
          .then(res => (res ? [res] : [])),
      };
    }
    if (
      description.includes('ע\' העברת מט"ח') ||
      (description.includes('העברת מט"ח') && Math.abs(chargeAmount) < 400) ||
      (description.includes('מטח') && Math.abs(chargeAmount) < 400) ||
      description.includes('F.C.COM') ||
      description.includes('ע.מפעולות-ישיר') ||
      description.includes('ריבית חובה') ||
      description.includes('FEE')
    ) {
      const description = transactions.length
        ? `['${transactions.map(t => t.source_reference).join("','")}']`
        : 'Missing';
      //NOTE: multiple suggestions business
      return {
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('financial')
          .then(res => (res ? [res] : [])),
        description,
      };
    }
    if (description.includes('ריבית זכות')) {
      //NOTE: multiple suggestions business
      return {
        description: 'Interest fees on Euro plus',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('financial')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('פועלים- דמי כרטיס')) {
      //NOTE: multiple suggestions business
      return {
        description: 'Bank creditcard fees',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('financial')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('אריה קריסטל')) {
      //NOTE: multiple suggestions business
      return {
        description: 'Water bill for 04-2022',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('house')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('aleksandra')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Software Consulting Fees (${previousMonth}/2023)`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (description.includes('denelop')) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `Software Development and Consulting ${previousMonth}/2023`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (chargeAmount === -12_000) {
      const previousMonth = previousTenantMonthName('2-digit');
      return {
        description: `${previousMonth}/2022`,
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }
    if (chargeAmount === -600) {
      return {
        description: 'Matic Zavadlal - April 2021',
        tags: await injector
          .get(TagsProvider)
          .getTagByNameLoader.load('business')
          .then(res => (res ? [res] : [])),
      };
    }

    return null;
  } catch (error) {
    throw errorSimplifier('Unexpected error fetching missing info suggestions', error);
  }
};

/**
 * The counterparty suggested for the charge's transactions that have none: the one business the
 * transaction suggestions agree on, or null.
 *
 * Fees are left out of a charge that has main transactions, as its counterparty comes from those.
 * A charge of fees alone has only the fees to complete, so there the suggestion is for them: the
 * bank or the network that charged the fee.
 */
const counterpartySuggestion: ChargesModule.ChargeResolvers['counterpartySuggestion'] = async (
  DbCharge,
  _,
  { injector },
) => {
  try {
    const transactions = await injector
      .get(TransactionsProvider)
      .transactionsByChargeIDLoader.load(DbCharge.id);
    const mainTransactions = transactions.filter(transaction => !transaction.is_fee);
    const feesOnly = mainTransactions.length === 0;
    const withoutCounterparty = (feesOnly ? transactions : mainTransactions).filter(
      transaction => !transaction.business_id,
    );
    if (withoutCounterparty.length === 0) {
      return null;
    }
    const businessIds = new Set(
      await Promise.all(
        withoutCounterparty.map(transaction => {
          const suggestion = suggestTransactionBusinessId(injector, transaction.id);
          // A fee's suggestion throws where the tenant has not set the fee's business (Swift, the
          // bank). On the row that is no suggestion, not an error.
          return feesOnly ? suggestion.catch(() => null) : suggestion;
        }),
      ),
    );
    const [businessId] = businessIds;
    if (businessIds.size !== 1 || !businessId) {
      return null;
    }
    const counterparty = await injector
      .get(FinancialEntitiesProvider)
      .getFinancialEntityByIdLoader.load(businessId);
    if (!counterparty) {
      return null;
    }
    return {
      counterparty,
      transactionIds: withoutCounterparty.map(transaction => transaction.id),
    };
  } catch (error) {
    throw errorSimplifier('Unexpected error fetching the counterparty suggestion', error);
  }
};

/**
 * A charge made only of fee transactions (a fee charged and refunded, or a lone fee) has no
 * counterparty and no documents, so as a derived COMMON charge it is reported as missing both.
 * Booked as COMMON on the general fees tax category it needs neither: suggest that, while the
 * charge's type is still derived.
 *
 * A fees-only charge stored as FINANCIAL is offered the same fix, whatever its tax category: that
 * type is for accounting-only charges with no bank transactions, and on a charge of fees it only
 * leaves the charge without a ledger.
 */
const generalFeesSuggestion: ChargesModule.ChargeResolvers['generalFeesSuggestion'] = async (
  DbCharge,
  _,
  { injector },
) => {
  try {
    const wronglyFinancial = DbCharge.type === 'FINANCIAL';
    if (DbCharge.type && !wronglyFinancial) {
      return null;
    }
    const [transactions, adminContext] = await Promise.all([
      injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(DbCharge.id),
      injector.get(AdminContextProvider).getVerifiedAdminContext(),
    ]);
    if (transactions.length === 0 || !transactions.every(transaction => transaction.is_fee)) {
      return null;
    }
    const { generalFeeTaxCategoryId } = adminContext.general.taxCategories;
    if (DbCharge.tax_category_id === generalFeeTaxCategoryId && !wronglyFinancial) {
      return null;
    }
    const taxCategory = await injector
      .get(TaxCategoriesProvider)
      .taxCategoryByIdLoader.load(generalFeeTaxCategoryId);
    return taxCategory ? { taxCategory } : null;
  } catch (error) {
    throw errorSimplifier('Unexpected error fetching the general fees suggestion', error);
  }
};

const commonChargeFields: ChargesModule.ChargeResolvers = {
  missingInfoSuggestions: missingInfoSuggestions as ChargeResolvers['missingInfoSuggestions'],
  counterpartySuggestion,
  generalFeesSuggestion,
};

export const chargeSuggestionsResolvers: ChargesModule.Resolvers = {
  Query: {
    similarCharges: async (
      _,
      {
        chargeId,
        withMissingTags = false,
        withMissingDescription = false,
        descriptionDifferentThan,
        tagsDifferentThan,
      },
      { injector },
    ) => {
      if (!chargeId?.trim()) {
        throw new GraphQLError('Charge ID is required');
      }

      try {
        const [mainCharge, { allBusinessIds, mainBusinessId }] = await Promise.all([
          injector
            .get(ChargesProvider)
            .getChargeByIdLoader.load(chargeId)
            .catch(e => {
              console.error('Error fetching charge', { chargeId, error: e });
              throw new GraphQLError('Error fetching charge');
            }),
          getChargeBusinesses(chargeId, injector),
        ]);

        if (!mainCharge) {
          throw new GraphQLError(`Charge not found: ${chargeId}`);
        }

        const candidateCharges = await injector
          .get(ChargesProvider)
          .getSimilarCharges({
            businessId: mainBusinessId,
            businessArray: allBusinessIds,
            withMissingTags,
            withMissingDescription,
            tagsDifferentThan: tagsDifferentThan ? [...tagsDifferentThan] : undefined,
            descriptionDifferentThan,
            ownerId: mainCharge.owner_id,
          })
          .catch(e => {
            console.error('Error fetching similar charges:', {
              chargeId,
              businessId: mainBusinessId,
              businessArray: allBusinessIds,
              error: e.message,
            });
            throw new GraphQLError('Error fetching similar charges');
          });

        const resolvedCandidates = await Promise.all(
          candidateCharges.map(async charge => ({
            charge,
            businesses: await getChargeBusinesses(
              charge as unknown as IGetChargesByIdsResult,
              injector,
            ),
          })),
        );
        return filterSimilarCharges(resolvedCandidates, { mainBusinessId, allBusinessIds });
      } catch (error) {
        throw errorSimplifier('Unexpected error fetching similar charges', error);
      }
    },
    similarChargesByBusiness: async (
      _,
      { businessId, ownerId: ownerIdInput, tagsDifferentThan, descriptionDifferentThan },
      { injector },
    ) => {
      if (!businessId?.trim()) {
        throw new GraphQLError('Business ID is required');
      }

      try {
        // Validate an explicit owner against the read scope (throws if out of
        // scope); otherwise default to the request's primary business.
        const trimmedOwnerId = ownerIdInput?.trim();
        let ownerId: string;
        if (trimmedOwnerId) {
          await injector.get(ScopeProvider).getReadScope([trimmedOwnerId]);
          ownerId = trimmedOwnerId;
        } else {
          ownerId = (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId;
        }

        const candidateCharges = await injector
          .get(ChargesProvider)
          .getSimilarCharges({
            businessId,
            tagsDifferentThan: tagsDifferentThan ? [...tagsDifferentThan] : undefined,
            descriptionDifferentThan,
            ownerId,
          })
          .catch(e => {
            console.error('Error fetching similar charges:', {
              businessId,
              ownerId,
              error: e.message,
            });
            throw new GraphQLError('Error fetching similar charges by business');
          });

        const resolvedCandidates = await Promise.all(
          candidateCharges.map(async charge => ({
            charge,
            businesses: await getChargeBusinesses(
              charge as unknown as IGetChargesByIdsResult,
              injector,
            ),
          })),
        );
        return filterSimilarCharges(resolvedCandidates, {
          mainBusinessId: businessId,
          allBusinessIds: null,
        });
      } catch (error) {
        throw errorSimplifier('Unexpected error fetching similar charges by business', error);
      }
    },
  },
  CommonCharge: commonChargeFields,
  FinancialCharge: commonChargeFields,
  ConversionCharge: commonChargeFields,
  SalaryCharge: commonChargeFields,
  InternalTransferCharge: commonChargeFields,
  DividendCharge: commonChargeFields,
  BusinessTripCharge: commonChargeFields,
  MonthlyVatCharge: commonChargeFields,
  BankDepositCharge: commonChargeFields,
  ForeignSecuritiesCharge: commonChargeFields,
  CreditcardBankCharge: commonChargeFields,
};
