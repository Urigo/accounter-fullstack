import {
  SetShareholdersDocument,
  type SetShareholdersMutation,
  type SetShareholdersMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetShareholders($year: Int!, $shareholders: [ShareholderInput!]!) {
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
    variables: SetShareholdersMutationVariables,
  ) => Promise<SetShareholdersMutation['setShareholders'] | void>;
};

export const useSetShareholders = (): UseSetShareholders => {
  const { fetching, execute } = useApiMutation({
    document: SetShareholdersDocument,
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
