import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type {
  UseGetFundsQuery,
  UseGetFundsQuery$data,
} from '../relay/__generated__/UseGetFundsQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetFundsQuery {
    allPensionFunds {
      id
      name
    }
    allTrainingFunds {
      id
      name
    }
  }
`;

type Fund = UseGetFundsQuery$data['allPensionFunds' | 'allTrainingFunds'][number];

const byName = (funds: readonly Fund[] | undefined): Fund[] =>
  (funds ?? []).toSorted((a, b) => a.name.localeCompare(b.name));

type UseGetFunds = {
  fetching: boolean;
  /** by name */
  pensionFunds: Fund[];
  /** by name */
  trainingFunds: Fund[];
};

/** The pension funds and the training funds (Hebrew: קרנות השתלמות) a worker can have. */
export const useGetFunds = (): UseGetFunds => {
  const [{ data, fetching, error }] = useLookupQuery<UseGetFundsQuery>(query, {});

  useQueryErrorToast(error, t('pension and training funds'));

  const pensionFunds = useMemo(() => byName(data?.allPensionFunds), [data]);
  const trainingFunds = useMemo(() => byName(data?.allTrainingFunds), [data]);

  return { fetching, pensionFunds, trainingFunds };
};
