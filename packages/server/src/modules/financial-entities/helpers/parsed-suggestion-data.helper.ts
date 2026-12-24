import { suggestionDataSchema } from './business-suggestion-data-schema.helper.js';

export type BusinessWithSuggestionData = {
  id: string;
  suggestion_data: unknown;
};

export type ParsedSuggestionData = {
  businessId: string;
  result: ReturnType<typeof suggestionDataSchema.safeParse>;
};

const parsedByBusinesses = new WeakMap<
  readonly BusinessWithSuggestionData[],
  ParsedSuggestionData[]
>();

/**
 * The suggestion data of every business in the list that has any, parsed, in the order of the list.
 *
 * Kept per list: `BusinessesProvider.getBusinessSuggestionData` returns the same list for the whole
 * request, and a new one after a business changes, so each business is parsed once per request and
 * not once per charge or transaction. Do not change a list after passing it here.
 */
export function getParsedSuggestionData(
  businesses: readonly BusinessWithSuggestionData[],
): readonly ParsedSuggestionData[] {
  let parsed = parsedByBusinesses.get(businesses);
  if (!parsed) {
    parsed = businesses
      .filter(business => business.suggestion_data)
      .map(business => ({
        businessId: business.id,
        result: suggestionDataSchema.safeParse(business.suggestion_data),
      }));
    parsedByBusinesses.set(businesses, parsed);
  }
  return parsed;
}
