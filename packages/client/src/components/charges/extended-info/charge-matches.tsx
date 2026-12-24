import { type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { ChargeMatchesTable } from '@/components/charge-matches/index.js';
import { t } from '../../../i18n/index.js';
import type { ChargeMatchesQuery } from '../../../relay/__generated__/ChargeMatchesQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccordionContent, AccordionItem, AccordionTrigger } from '../../ui/accordion.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

const chargeMatchesQuery = graphql`
  query ChargeMatchesQuery($chargeId: UUID!) {
    findChargeMatches(chargeId: $chargeId) {
      matches {
        chargeId
        ...ChargeMatches_matches
      }
    }
  }
`;

type Props = {
  chargeId: string;
  isOpened?: boolean;
  onChange: () => void;
};

export const ChargeMatches = ({ chargeId, isOpened, onChange }: Props): ReactElement => {
  const [{ data, fetching }] = useSectionQuery<ChargeMatchesQuery>(
    chargeMatchesQuery,
    {
      chargeId,
    },
    { pause: !isOpened },
  );

  return (
    <AccordionItem value="charges-matches">
      <AccordionTrigger>{t('Charge Matches')}</AccordionTrigger>
      <AccordionContent>
        {fetching && !data ? (
          <AccounterBarSpinner />
        ) : (
          <RelayProvider>
            <ChargeMatchesTable
              originChargeId={chargeId}
              chargesProps={data?.findChargeMatches.matches}
              onChange={onChange}
            />
          </RelayProvider>
        )}
      </AccordionContent>
    </AccordionItem>
  );
};
