import { Suspense, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useFragment } from 'react-relay';
import type { GraphQLTaggedNode } from 'relay-runtime';
import type { ChargeExpansion_charge$key } from '../__generated__/ChargeExpansion_charge.graphql.js';
import { ChargeExtendedInfoView } from '../../components/charges/charge-extended-info.js';
import type { ChargeExpansionFieldsFragment } from '../../gql/graphql.js';
import {
  chargeExpansionFragment,
  chargeExpansionParts,
  type ChargeExpansionPart,
} from './charge-expansion.js';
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
 * that grows as the deferred fields arrive. Here each deferred part is read by a `PartReader`,
 * which suspends on its own until the part is in, and the parts read so far are merged into that
 * object. So a section appears when its part arrives, and the rest of the panel never waits.
 */
export function ChargeExpansionPanel({ charge, onChange, onChargeDeleted }: Props): ReactElement {
  const main = useFragment<ChargeExpansion_charge$key>(chargeExpansionFragment, charge);

  const [read, setRead] = useState<PartsRead>({});
  const onRead = useCallback((name: string, data: object) => {
    setRead(current => (current[name] === data ? current : { ...current, [name]: data }));
  }, []);

  const details = useMemo(() => mergeExpansion(main, chargeExpansionParts, read), [main, read]);

  return (
    <>
      {chargeExpansionParts.map(part => {
        const source = partSource(part, main, read);
        return source ? (
          <Suspense key={part.name} fallback={null}>
            <PartReader part={part} source={source} onRead={onRead} />
          </Suspense>
        ) : null;
      })}
      <ChargeExtendedInfoView
        // The object has the fields the urql fragment names, selected by the Relay copy of that
        // fragment (`charge-expansion.ts`), which a test keeps in step with it.
        charge={details as unknown as ChargeExpansionFieldsFragment}
        fetching={false}
        failed={false}
        onChange={onChange}
        onChargeDeleted={onChargeDeleted}
      />
    </>
  );
}

/** Reads one deferred part and reports it. Renders nothing; it exists to suspend by itself. */
function PartReader({
  part,
  source,
  onRead,
}: {
  part: ChargeExpansionPart;
  source: object;
  onRead: (name: string, data: object) => void;
}): null {
  const data = useFragment(part.fragment as GraphQLTaggedNode, source as never) as object | null;
  useEffect(() => {
    if (data) {
      onRead(part.name, data);
    }
  }, [part.name, data, onRead]);
  return null;
}
