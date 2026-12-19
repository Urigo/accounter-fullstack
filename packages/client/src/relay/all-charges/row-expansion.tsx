import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { fetchQuery, useRelayEnvironment } from 'react-relay';
import { createOperationDescriptor, getRequest } from 'relay-runtime';
import type { ChargeExpansion_charge$key } from '../__generated__/ChargeExpansion_charge.graphql.js';
import type { ChargeExpansionBatchQuery } from '../__generated__/ChargeExpansionBatchQuery.graphql.js';
import type { ChargeExpansionQuery } from '../__generated__/ChargeExpansionQuery.graphql.js';
import { AccounterBarSpinner } from '../../components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert.js';
import { Button } from '../../components/ui/button.js';
import { t } from '../../i18n/index.js';
import { wasSentRecently } from '../network.js';
import { useStoreQuery, type StoreQueryPolicy } from '../use-store-query.js';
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
  // For judging the prefetch on real use: was this row asked for before it was opened?
  useEffect(() => {
    if (!expandAll) {
      noteRowOpened(chargeId);
    }
    // Once per opening: the row is mounted while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A try after a failure asks the server again.
  const [attempt, setAttempt] = useState(0);

  const spinner = <AccounterBarSpinner className="my-5 self-center text-gray-900" />;
  const panel = (charge: ChargeExpansion_charge$key): ReactElement => (
    <ChargeExpansionPanel charge={charge} onChange={onChange} onChargeDeleted={onChargeDeleted} />
  );

  return (
    <div className="flex flex-col">
      <ErrorBoundary fallbackRender={DetailsError} onReset={() => setAttempt(a => a + 1)}>
        {expandAll ? (
          batchDetails ? (
            panel(batchDetails)
          ) : (
            spinner
          )
        ) : (
          <OwnDetails
            key={`${chargeId}:${attempt}`}
            chargeId={chargeId}
            retry={attempt > 0}
            spinner={spinner}
            render={panel}
          />
        )}
      </ErrorBoundary>
    </div>
  );
}

/**
 * The charge's details from a request of the row's own. It starts when the row opens, and what the
 * store already has of the charge shows at once: it was fetched as the pointer came near, or the
 * row was open before. It reads without suspending, so the details show as soon as they are in
 * (see `useStoreQuery`).
 */
function OwnDetails({
  chargeId,
  retry,
  spinner,
  render,
}: {
  chargeId: string;
  retry: boolean;
  spinner: ReactElement;
  render: (charge: ChargeExpansion_charge$key) => ReactElement;
}): ReactElement {
  const variables = useMemo(() => ({ id: chargeId }), [chargeId]);
  // Fetched a moment ago, by the pointer's approach to the row or by an earlier opening: what the
  // store has is shown as it is, and a request still in flight is joined. Otherwise the store's
  // copy shows while a request brings it up to date.
  const policy = useMemo<StoreQueryPolicy>(
    () =>
      retry
        ? 'network-only'
        : wasSentRecently(chargeExpansionQuery, variables)
          ? 'store-or-network'
          : 'store-and-network',
    [retry, variables],
  );
  const data = useStoreQuery<ChargeExpansionQuery>(chargeExpansionQuery, variables, policy);
  if (!data) {
    return spinner;
  }
  const charge = data.node?.charge;
  // No charge with this id any more, or one outside the read scope.
  return charge ? (
    render(charge)
  ) : (
    <p>{t('Error fetching extended information for this charge')}</p>
  );
}

function DetailsError({ resetErrorBoundary }: FallbackProps): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertTitle>{t('The charge’s details could not be loaded')}</AlertTitle>
      <AlertDescription>
        <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
          {t('Try again')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

type Batch = { ids: string[]; release: () => void };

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
}: ExpandAllDetailsProps): null {
  const environment = useRelayEnvironment();
  const held = useRef<Batch[]>([]);

  const release = useCallback(() => {
    for (const batch of held.current) {
      batch.release();
    }
    held.current = [];
  }, []);

  useEffect(() => {
    if (!active) {
      if (held.current.length > 0) {
        release();
        onClear();
      }
      return;
    }
    const covered = new Set(held.current.flatMap(batch => batch.ids));
    const ids = chargeIds.filter(id => !covered.has(id));
    if (ids.length === 0) {
      return;
    }
    // Reported once the first part is in, from the store and without suspending: the details of
    // each charge follow the store from there.
    const operation = createOperationDescriptor(getRequest(chargeExpansionBatchQuery), { ids });
    const hold = environment.retain(operation);
    let reported = false;
    const report = (): void => {
      const snapshot = environment.lookup(operation.fragment);
      if (reported || snapshot.isMissingData) {
        return;
      }
      reported = true;
      const { nodes } = snapshot.data as ChargeExpansionBatchQuery['response'];
      const details = new Map<string, ChargeExpansion_charge$key>();
      for (const node of nodes) {
        if (node?.charge) {
          details.set(node.id, node.charge);
        }
      }
      onDetails(details);
    };
    // What the store has shows at once; the request brings it up to date.
    report();
    const request = fetchQuery<ChargeExpansionBatchQuery>(
      environment,
      chargeExpansionBatchQuery,
      { ids },
      { fetchPolicy: 'network-only' },
    ).subscribe({
      next: report,
      complete: report,
      // A row whose details failed shows its spinner; opening it alone asks again.
      error: () => undefined,
    });
    held.current = [
      ...held.current,
      {
        ids,
        release: () => {
          request.unsubscribe();
          hold.dispose();
        },
      },
    ];
  }, [active, chargeIds, environment, release, onClear, onDetails]);

  useEffect(() => release, [release]);

  return null;
}
