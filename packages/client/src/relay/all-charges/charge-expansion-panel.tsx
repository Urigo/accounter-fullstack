import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { useFragment, useRelayEnvironment } from 'react-relay';
import type { GraphQLTaggedNode, SingularReaderSelector } from 'relay-runtime';
import type { ChargeExpansion_charge$key } from '../__generated__/ChargeExpansion_charge.graphql.js';
import { ChargeExtendedInfoView } from '../../components/charges/charge-extended-info.js';
import type { ChargeExpansionFieldsFragment } from '../../gql/graphql.js';
import { readSelector, singularSelector, useSelectorSubscriptions } from '../use-store-fragment.js';
import { chargeExpansionFragment, chargeExpansionParts } from './charge-expansion.js';
import { mergeExpansion, partSource, type PartsRead } from './expansion-data.js';

type Props = {
  /** The charge, from `ChargeExpansionQuery` or `ChargeExpansionBatchQuery`. */
  charge: ChargeExpansion_charge$key;
  /** Called after an action in a section changed the charge. */
  onChange: () => void;
  /** Called when an action emptied the charge and the server deleted it. */
  onChargeDeleted: (chargeId: string) => void;
};

/**
 * The expanded details of a charge, read through Relay.
 *
 * The sections themselves are the shared ones (`ChargeExtendedInfoView`). They take one object
 * that grows as the deferred fields arrive. Here the deferred parts are read from the store as
 * they arrive, without suspending (see `useStoreFragments`), and the parts read so far are merged
 * into that object. So a section appears as soon as its part is in, and the rest never waits.
 */
export function ChargeExpansionPanel({ charge, onChange, onChargeDeleted }: Props): ReactElement {
  const main = useFragment<ChargeExpansion_charge$key>(chargeExpansionFragment, charge);

  // The parts in order, so that a part nested in another is read once that one is in.
  const environment = useRelayEnvironment();
  const [version, setVersion] = useState(0);
  const readAgain = useCallback(() => setVersion(v => v + 1), []);
  const { read, selectors, missing } = useMemo(() => {
    void version;
    const partsRead: Record<string, object> = {};
    const partSelectors: SingularReaderSelector[] = [];
    const partsMissing: boolean[] = [];
    for (const part of chargeExpansionParts) {
      const source = partSource(part, main, partsRead);
      const selector = source ? singularSelector(part.fragment as GraphQLTaggedNode, source) : null;
      if (!selector) {
        continue;
      }
      const data = readSelector<object>(environment, selector);
      partSelectors.push(selector);
      partsMissing.push(data === null);
      if (data) {
        partsRead[part.name] = data;
      }
    }
    return {
      read: partsRead as PartsRead,
      selectors: partSelectors,
      missing: partsMissing,
    };
  }, [environment, main, version]);
  useSelectorSubscriptions(selectors, missing, readAgain);

  const details = useMemo(() => mergeExpansion(main, chargeExpansionParts, read), [main, read]);

  return (
    <ChargeExtendedInfoView
      // The object has the fields the urql fragment names, selected by the Relay copy of that
      // fragment (`charge-expansion.ts`), which a test keeps in step with it.
      charge={details as unknown as ChargeExpansionFieldsFragment}
      fetching={false}
      failed={false}
      onChange={onChange}
      onChargeDeleted={onChargeDeleted}
    />
  );
}
