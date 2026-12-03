import { Suspense, useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import {
  loadQuery,
  usePreloadedQuery,
  useQueryLoader,
  useRelayEnvironment,
  type PreloadedQuery,
} from 'react-relay';
import { getRequest } from 'relay-runtime';
import type { ChargeExpansion_charge$key } from '../__generated__/ChargeExpansion_charge.graphql.js';
import type { ChargeExpansionBatchQuery } from '../__generated__/ChargeExpansionBatchQuery.graphql.js';
import type { ChargeExpansionQuery } from '../__generated__/ChargeExpansionQuery.graphql.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert.js';
import { Button } from '../../components/ui/button.js';
import { wasSentRecently } from '../network.js';
import { ChargeExpansionPanel } from './charge-expansion-panel.js';
import { chargeExpansionBatchQuery, chargeExpansionQuery } from './charge-expansion.js';
import { noteRowOpened } from './prefetch-stats.js';

/** The details of charges that were fetched together, by charge id. */
export type BatchDetails = ReadonlyMap<string, ChargeExpansion_charge$key>;

type RowExpansionProps = {
  chargeId: string;
  /**
   * Whether every row is expanded. The details then come from the list's batched request
   * (`batchDetails`), not from a request of this row's own.
   */
  expandAll: boolean;
  /** This charge's details from the batched request, once its first part is in. */
  batchDetails: ChargeExpansion_charge$key | undefined;
  /** Called after an action in the details changed the charge. */
  onChange: () => void;
  /** Called when an action emptied the charge and the server deleted it. */
  onChargeDeleted: (chargeId: string) => void;
};

/**
 * The details under an expanded row. Mounted while the row is expanded: it starts the request when
 * it mounts, and what the store already has of the charge shows at once (it was fetched as the
 * pointer came near, or the row was open before).
 */
export function RowExpansion({
  chargeId,
  expandAll,
  batchDetails,
  onChange,
  onChargeDeleted,
}: RowExpansionProps): ReactElement {
  const [queryRef, load] = useQueryLoader<ChargeExpansionQuery>(chargeExpansionQuery);
  const loadDetails = useCallback(() => {
    const variables = { id: chargeId };
    // Fetched a moment ago, by the pointer's approach to the row or by an earlier opening: what
    // the store has is shown as it is, and a request still in flight is joined. Otherwise the
    // store's copy shows while a request brings it up to date.
    const fresh = wasSentRecently(getRequest(chargeExpansionQuery).params.name, variables);
    load(variables, { fetchPolicy: fresh ? 'store-or-network' : 'store-and-network' });
  }, [load, chargeId]);
  useEffect(() => {
    if (!expandAll) {
      loadDetails();
    }
  }, [expandAll, loadDetails]);
  // For judging the prefetch on real use: was this row asked for before it was opened?
  useEffect(() => {
    if (!expandAll) {
      noteRowOpened(chargeId);
    }
    // Once per opening: the row is mounted while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spinner = <AccounterBarSpinner className="my-5 self-center text-gray-900" />;
  const panel = (charge: ChargeExpansion_charge$key): ReactElement => (
    <ChargeExpansionPanel charge={charge} onChange={onChange} onChargeDeleted={onChargeDeleted} />
  );

  return (
    <div className="flex flex-col">
      <ErrorBoundary fallbackRender={DetailsError} onReset={loadDetails}>
        <Suspense fallback={spinner}>
          {expandAll ? (
            batchDetails ? (
              panel(batchDetails)
            ) : (
              spinner
            )
          ) : queryRef ? (
            <LoadedDetails queryRef={queryRef} render={panel} />
          ) : (
            spinner
          )}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function LoadedDetails({
  queryRef,
  render,
}: {
  queryRef: PreloadedQuery<ChargeExpansionQuery>;
  render: (charge: ChargeExpansion_charge$key) => ReactElement;
}): ReactElement {
  const data = usePreloadedQuery<ChargeExpansionQuery>(chargeExpansionQuery, queryRef);
  const charge = data.node?.charge;
  // No charge with this id any more, or one outside the read scope.
  return charge ? render(charge) : <p>Error fetching extended information for this charge</p>;
}

function DetailsError({ resetErrorBoundary }: FallbackProps): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertTitle>The charge’s details could not be loaded</AlertTitle>
      <AlertDescription>
        <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

type Batch = { ids: string[]; queryRef: PreloadedQuery<ChargeExpansionBatchQuery> };

type ExpandAllDetailsProps = {
  /** Whether every row is expanded. */
  active: boolean;
  /** The charges in the list, in order. */
  chargeIds: string[];
  /** Receives the details that arrived, to add to what the list already has. */
  onDetails: (details: BatchDetails) => void;
  /** Called when expand-all is turned off and the batched requests are let go. */
  onClear: () => void;
};

/**
 * With every row expanded, one request brings the details of all the charges in the list, where a
 * request per row would be thirty at a time. When the list loads another window, one more request
 * brings that window's. Renders nothing visible.
 */
export function ExpandAllDetails({
  active,
  chargeIds,
  onDetails,
  onClear,
}: ExpandAllDetailsProps): ReactElement {
  const environment = useRelayEnvironment();
  const [batches, setBatches] = useState<Batch[]>([]);
  // The same list, for the effects: they must not run again because it changed.
  const held = useRef<Batch[]>([]);

  const release = useCallback(() => {
    for (const batch of held.current) {
      batch.queryRef.dispose();
    }
    held.current = [];
  }, []);

  useEffect(() => {
    if (!active) {
      if (held.current.length > 0) {
        release();
        setBatches([]);
        onClear();
      }
      return;
    }
    const covered = new Set(held.current.flatMap(batch => batch.ids));
    const ids = chargeIds.filter(id => !covered.has(id));
    if (ids.length === 0) {
      return;
    }
    const queryRef = loadQuery<ChargeExpansionBatchQuery>(
      environment,
      chargeExpansionBatchQuery,
      { ids },
      { fetchPolicy: 'store-and-network' },
    );
    held.current = [...held.current, { ids, queryRef }];
    setBatches(held.current);
  }, [active, chargeIds, environment, release, onClear]);

  useEffect(() => release, [release]);

  return (
    <>
      {batches.map(batch => (
        <ErrorBoundary key={batch.ids[0]} fallback={null}>
          <Suspense fallback={null}>
            <BatchReader queryRef={batch.queryRef} onDetails={onDetails} />
          </Suspense>
        </ErrorBoundary>
      ))}
    </>
  );
}

/** Reads one batched request once its first part is in, and reports each charge's details. */
function BatchReader({
  queryRef,
  onDetails,
}: {
  queryRef: PreloadedQuery<ChargeExpansionBatchQuery>;
  onDetails: (details: BatchDetails) => void;
}): null {
  const { nodes } = usePreloadedQuery<ChargeExpansionBatchQuery>(
    chargeExpansionBatchQuery,
    queryRef,
  );
  useEffect(() => {
    const details = new Map<string, ChargeExpansion_charge$key>();
    for (const node of nodes) {
      if (node?.charge) {
        details.set(node.id, node.charge);
      }
    }
    onDetails(details);
  }, [nodes, onDetails]);
  return null;
}
