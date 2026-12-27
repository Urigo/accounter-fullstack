import type { Suggestions } from '../../__generated__/types.js';

export type * from './__generated__/types.js';
export type { Json, pcn874_record_type } from './__generated__/businesses.types.js';
export type { currency } from './__generated__/tax-categories.types.js';
// Named: more than one generated module declares `stringArray` and `numberArray`.
export type { numberArray, stringArray } from './__generated__/businesses.types.js';
export type * from './__generated__/businesses.types.js';
export type * from './__generated__/businesses-usage.types.js';
export type * from './__generated__/entity-ensure.types.js';
export type * from './__generated__/businesses-operation.types.js';
export type * from './__generated__/admin-businesses.types.js';
export type * from './__generated__/financial-entities.types.js';
export type * from './__generated__/classification-history.types.js';
export type * from './__generated__/locked-period-use.types.js';
export type * from './__generated__/tax-categories.types.js';
export type * from './__generated__/clients.types.js';

export type {
  SuggestionData,
  EmailListenerConfig,
} from './helpers/business-suggestion-data-schema.helper.js';

/**
 * A business's suggestions as its resolver hands them on: the tags are still the references stored
 * in the business's suggestion data, and are loaded only when a query asks for them.
 */
export type SuggestionsProto = Omit<Suggestions, 'tags' | '__typename'> & {
  tagReferences: readonly string[];
};
