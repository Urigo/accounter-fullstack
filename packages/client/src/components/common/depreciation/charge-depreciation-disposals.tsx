import { useCallback, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import type { ChargeDepreciationDisposalsQuery } from '../../../relay/__generated__/ChargeDepreciationDisposalsQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { DepreciationDisposalsList } from './depreciation-disposals-list.js';

const chargeDepreciationDisposalsQuery = graphql`
  query ChargeDepreciationDisposalsQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ... on CommonCharge {
        depreciationDisposals {
          id
          ...DepreciationDisposalsList_disposals
        }
      }
    }
  }
`;

type Props = {
  chargeId: string;
  onChange?: () => void;
};

/** The asset disposals and cost refunds a sale / refund charge carries the money for */
export function ChargeDepreciationDisposals({ chargeId, onChange }: Props): ReactElement {
  const [{ data, fetching }, refetch] = useSectionQuery<ChargeDepreciationDisposalsQuery>(
    chargeDepreciationDisposalsQuery,
    { chargeId },
  );

  const onDisposalsChange = useCallback(() => {
    void refetch();
    onChange?.();
  }, [refetch, onChange]);

  if (fetching) {
    return <AccounterBarSpinner className="self-center" />;
  }
  const disposals = data?.charge.depreciationDisposals ?? [];
  return (
    <RelayProvider>
      <DepreciationDisposalsList disposals={disposals} showAsset onChange={onDisposalsChange} />
    </RelayProvider>
  );
}
