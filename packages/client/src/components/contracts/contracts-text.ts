import { t } from '../../i18n/index.js';
import {
  daysBetween,
  type Attention,
  type ContractTerms,
  type DescribedContract,
} from './contracts-model.js';
import { ISSUE_BLOCKER_TEXT } from './issue-blocker-text.js';

/** How far today is from the start or the end of the contract's term. */
export function termNote(
  { contract, stage }: DescribedContract<ContractTerms>,
  today: string,
): string {
  if (stage === 'inactive') {
    return '';
  }
  if (stage === 'upcoming') {
    const days = daysBetween(today, contract.startDate);
    return days === 1 ? t('Starts tomorrow') : t('Starts in {days} days', { days });
  }
  const left = daysBetween(today, contract.endDate);
  switch (left) {
    case -1:
      return t('Ended yesterday');
    case 0:
      return t('Ends today');
    case 1:
      return t('Ends tomorrow');
    default:
      return left > 0
        ? t('{days} days left', { days: left })
        : t('Ended {days} days ago', { days: -left });
  }
}

/** What a contract needs attention for: in a word or two, and in a sentence. */
export function attentionText(attention: Attention): { label: string; reason: string } {
  switch (attention.kind) {
    case 'ended':
      return {
        label: t('Past its end'),
        reason: t('It ended and is still active, so it can still be billed'),
      };
    case 'ending':
      return { label: t('Renew soon'), reason: t('It ends soon and nothing follows it') };
    case 'blocked':
      return { label: t("Can't be billed"), reason: ISSUE_BLOCKER_TEXT[attention.blocker] };
    case 'zero':
      return { label: t('No amount'), reason: t('Its amount is zero') };
  }
}
