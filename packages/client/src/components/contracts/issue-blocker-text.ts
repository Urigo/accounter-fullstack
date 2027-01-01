import type { ContractIssueBlocker } from '../../gql/schema-types.js';
import { t } from '../../i18n/index.js';

/** Why no document can be issued for a contract. */
export const ISSUE_BLOCKER_TEXT: Record<ContractIssueBlocker, string> = {
  CLIENT_NOT_IN_GREEN_INVOICE: t(
    'The client has no Green Invoice id, so no document can be issued',
  ),
  MISSING_PRODUCT: t('No product is set, so no document can be issued'),
  MISSING_PLAN: t('No plan is set, so no document can be issued'),
};
