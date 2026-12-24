import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCopyShareholdersFromYearMutation } from '../relay/__generated__/UseCopyShareholdersFromYearMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCopyShareholdersFromYearMutation> = graphql`
  mutation UseCopyShareholdersFromYearMutation($fromYear: Int!, $toYear: Int!) {
    copyShareholdersFromYear(fromYear: $fromYear, toYear: $toYear) {
      id
      idNumber
      fullName
      isControllingShareholder
      dividendRightsPercent
      votingRightsPercent
      otherRightsPercent
      isMaterialShareholder
      salaryMonths1To9
      salaryMonths10To12
      otherPayments
      businessId
    }
  }
`;

type UseCopyShareholdersFromYear = {
  fetching: boolean;
  /**
   * Copies the active business's shareholders of `fromYear` into `toYear`, which must have none.
   * Resolves to the copied shareholders: an empty list when `fromYear` has none.
   */
  copyShareholdersFromYear: (
    variables: UseCopyShareholdersFromYearMutation['variables'],
  ) => Promise<UseCopyShareholdersFromYearMutation['response']['copyShareholdersFromYear'] | void>;
};

export const useCopyShareholdersFromYear = (): UseCopyShareholdersFromYear => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ fromYear, toYear }) => `copyShareholdersFromYear-${fromYear}-${toYear}`,
    loadingMessage: ({ fromYear }) => t('Copying the shareholders of {fromYear}', { fromYear }),
    errorMessage: ({ fromYear, toYear }) =>
      t('Error copying the shareholders of {fromYear} into {toYear}', { fromYear, toYear }),
    select: data => data.copyShareholdersFromYear,
    successToast: (shareholders, { fromYear, toYear }) =>
      shareholders.length === 0
        ? { variant: 'info', title: t('No shareholders in {fromYear}', { fromYear }) }
        : {
            title: t('Shareholders copied'),
            description:
              shareholders.length === 1
                ? t('1 shareholder copied from {fromYear} into {toYear}', { fromYear, toYear })
                : t('{count} shareholders copied from {fromYear} into {toYear}', {
                    count: shareholders.length,
                    fromYear,
                    toYear,
                  }),
          },
    // Creates rows: a double click must not send it twice (the second would fail anyway, as the
    // target year is no longer empty)
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });

  return { fetching, copyShareholdersFromYear: execute };
};
