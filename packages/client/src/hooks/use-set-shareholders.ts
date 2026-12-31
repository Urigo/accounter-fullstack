import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetShareholdersMutation } from '../relay/__generated__/UseSetShareholdersMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetShareholdersMutation> = graphql`
  mutation UseSetShareholdersMutation($year: Int!, $shareholders: [ShareholderInput!]!) {
    setShareholders(year: $year, shareholders: $shareholders) {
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

type UseSetShareholders = {
  fetching: boolean;
  /** Replaces the active business's shareholders of a tax year; the list order is the report order. */
  setShareholders: (
    variables: UseSetShareholdersMutation['variables'],
  ) => Promise<UseSetShareholdersMutation['response']['setShareholders'] | void>;
};

export const useSetShareholders = (): UseSetShareholders => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ year }) => `setShareholders-${year}`,
    loadingMessage: t('Saving shareholders'),
    errorMessage: ({ year }) => t('Error saving the shareholders of {year}', { year }),
    select: data => data.setShareholders,
    successToast: (shareholders, { year }) => ({
      title: t('Shareholders saved'),
      description:
        shareholders.length === 1
          ? t('1 shareholder for {year}', { year })
          : t('{count} shareholders for {year}', { count: shareholders.length, year }),
    }),
  });

  return { fetching, setShareholders: execute };
};
