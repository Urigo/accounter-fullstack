import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { ChargeMatchesTable } from '@/components/charge-matches/index.js';
import { ChargeMatchesDocument } from '../../../gql/graphql.js';
import { usePointerNear } from '../../../hooks/use-pointer-near.js';
import { AccordionContent, AccordionItem, AccordionTrigger } from '../../ui/accordion.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ChargeMatches($chargeId: UUID!) {
    findChargeMatches(chargeId: $chargeId) {
      matches {
        chargeId
        ...ChargeMatchesTableFields
      }
    }
  }
`;

/** Matches fetched ahead of the click are shown as they are when opened within this long. */
export const MATCHES_FRESH_MS = 30_000;

type Props = {
  chargeId: string;
  isOpened?: boolean;
  onChange: () => void;
};

/**
 * The "Charge Matches" section of a charge's details. Finding the matches takes a request of its
 * own, sent when the section is opened, or already when the pointer comes to rest near it or the
 * keyboard reaches it, so that they are there by the time it is clicked.
 */
export const ChargeMatches = ({ chargeId, isOpened, onChange }: Props): ReactElement => {
  // Set once the matches are worth fetching ahead of the click; the query then runs whether the
  // section is open or not, and opening it shows what it found.
  const [wanted, setWanted] = useState(false);
  const want = useCallback(() => setWanted(true), []);
  const nearRef = usePointerNear<HTMLDivElement>(want, { enabled: !wanted && !isOpened });

  const [{ data, fetching }, refetch] = useQuery({
    query: ChargeMatchesDocument,
    variables: {
      chargeId,
    },
    pause: !isOpened && !wanted,
  });

  // Matches fetched on approach a while before the section is opened are fetched again then, as
  // they would have been without the approach. The ones on screen stay until the new ones are in.
  const fetchedAt = useRef<number | null>(null);
  useEffect(() => {
    if (data && !fetching) {
      fetchedAt.current = Date.now();
    }
  }, [data, fetching]);
  const wasOpened = useRef(isOpened);
  useEffect(() => {
    const justOpened = isOpened && !wasOpened.current;
    wasOpened.current = isOpened;
    if (
      justOpened &&
      fetchedAt.current !== null &&
      Date.now() - fetchedAt.current > MATCHES_FRESH_MS
    ) {
      refetch({ requestPolicy: 'network-only' });
    }
  }, [isOpened, refetch]);

  return (
    <AccordionItem ref={nearRef} value="charges-matches" onFocus={want}>
      <AccordionTrigger>Charge Matches</AccordionTrigger>
      <AccordionContent>
        {fetching && !data ? (
          <AccounterBarSpinner />
        ) : (
          <ChargeMatchesTable
            originChargeId={chargeId}
            chargesProps={data?.findChargeMatches.matches}
            onChange={onChange}
          />
        )}
      </AccordionContent>
    </AccordionItem>
  );
};
