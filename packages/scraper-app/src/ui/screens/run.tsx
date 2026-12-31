import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Landmark } from 'lucide-react';
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
} from '../components/accounter.js';
import { Banner, PageHead, SectionHead } from '../components/honeycomb.js';
import { OtpDialog } from '../components/run/otp-dialog.js';
import {
  rangeDates,
  rangeProblem,
  RunControls,
  type RunRange,
} from '../components/run/run-controls.js';
import { RunSummary } from '../components/run/run-summary.js';
import { SourceCard, type LastRun } from '../components/run/source-card.js';
import { TextButton, TextLink } from '../components/text-link.js';
import { useVaultData } from '../contexts/vault-data.js';
import { screenHref } from '../lib/screens.js';
import { SOURCE_LABELS } from '../lib/source-types.js';
import { sourceDetail, sourceName } from '../lib/sources.js';
import type { HistoryState } from '../lib/use-history.js';
import { isFinished, type UseRunSocketResult } from '../lib/ws.js';

/** What each source did the last time it ran, from the runs the app remembers. */
function lastRuns(history: HistoryState): Map<string, LastRun> {
  const runs = new Map<string, LastRun>();
  for (const { startedAt, sources } of history.records ?? []) {
    for (const { sourceId, status } of sources) {
      if (!runs.has(sourceId)) runs.set(sourceId, { at: startedAt, status });
    }
  }
  return runs;
}

export function Run({
  socket,
  history,
}: {
  socket: UseRunSocketResult;
  history: HistoryState;
}): ReactElement {
  const {
    send,
    connection,
    taskStates,
    runStatus,
    finished,
    runError,
    clearResults,
    otpSubmitted,
  } = socket;
  const { sources, accounts, businesses, settings } = useVaultData();
  // Every source runs unless the user leaves it out, also one that is added later.
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  // Null until the user changes it: until then it follows the settings.
  const [chosenRange, setChosenRange] = useState<RunRange | null>(null);
  const defaultMonths = settings?.defaultDateRangeMonths ?? 3;
  const range: RunRange = chosenRange ?? { kind: 'months', months: defaultMonths };
  const [notSent, setNotSent] = useState(false);
  // Sources whose code the user puts off: the card then has the button that asks for it.
  const [postponed, setPostponed] = useState<ReadonlySet<string>>(new Set());

  const running = runStatus === 'running';
  const locked = running || connection === 'lost';
  const canStart = !locked && rangeProblem(range) === null;
  const known = useMemo(() => new Map((sources ?? []).map(s => [s.id, s])), [sources]);
  const previous = useMemo(() => lastRuns(history), [history]);
  const selected = (sources ?? []).filter(s => !leftOut.has(s.id));

  // A source that asks for a code anew asks in the dialog, whatever became of the last time.
  const waitingForCode = [...taskStates].filter(([, s]) => s.status === 'otp-required');
  const waitingIds = waitingForCode.map(([id]) => id).join();
  useEffect(() => {
    setPostponed(ids => new Set([...ids].filter(id => waitingIds.split(',').includes(id))));
  }, [waitingIds]);
  const askedFor = waitingForCode.map(([id]) => id).find(id => !postponed.has(id));

  /** Starts a run of `sourceIds` over the chosen range. */
  function start(sourceIds: string[], clear: boolean) {
    const sent = send({ type: 'run-start', sourceIds, ...rangeDates(range) });
    setNotSent(!sent);
    if (sent && clear) clearResults();
  }

  function setSelected(id: string, include: boolean) {
    setLeftOut(ids => {
      const next = new Set(ids);
      if (include) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const nameOf = (id: string) => {
    const source = known.get(id);
    return source ? sourceName(source) : 'A source that was removed';
  };
  // Sources that ran and were removed since still show what they brought.
  const removed = [...taskStates.keys()].filter(id => sources && !known.has(id));
  const ended = [...taskStates.values()].filter(s => isFinished(s.status)).length;
  const allSelected = selected.length === sources?.length;

  return (
    <div className="space-y-6">
      <PageHead title="Run">
        Reads your banks and cards, and sends what is new to Accounter.
      </PageHead>

      {connection === 'lost' && (
        <Banner tone="danger" role="alert" title="Not connected to the scraper app">
          Is it still running in the terminal? This page connects again by itself.
        </Banner>
      )}
      {(runError || notSent) && connection !== 'lost' && (
        <Banner tone="danger" role="alert" title={runError ?? 'The run could not be started'}>
          {businesses?.length === 0 && (
            <>
              Add the business your accounts go to in{' '}
              <TextLink href={screenHref('businesses')}>Businesses</TextLink>.
            </>
          )}
        </Banner>
      )}

      {sources?.length === 0 && taskStates.size === 0 ? (
        <Empty className="border border-dashed border-hc-line">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Landmark aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No banks or cards yet</EmptyTitle>
            <EmptyDescription>
              Add the login of a bank or a card company, and it can be read from here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <a href={screenHref('sources')}>Add a source</a>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <RunControls
            range={range}
            defaultMonths={defaultMonths}
            onRangeChange={setChosenRange}
            selectedCount={selected.length}
            running={running}
            progress={{ done: ended, total: taskStates.size }}
            disabled={selected.length === 0 || connection === 'lost'}
            onRun={() =>
              start(
                selected.map(s => s.id),
                true,
              )
            }
          />

          {finished && !running && taskStates.size > 0 && (
            <RunSummary
              finished={finished}
              results={[...taskStates].map(([id, state]) => ({ name: nameOf(id), state }))}
            />
          )}

          <section aria-label="Sources" className="space-y-3">
            <SectionHead title="Sources">
              {sources && sources.length > 1 && !running && (
                <TextButton
                  onClick={() =>
                    setLeftOut(allSelected ? new Set(sources.map(s => s.id)) : new Set())
                  }
                >
                  {allSelected ? 'Select none' : 'Select all'}
                </TextButton>
              )}
            </SectionHead>
            {!sources && (
              <div aria-busy="true" aria-label="Loading sources" className="space-y-3">
                <Skeleton className="h-20 rounded-hc-lg" />
                <Skeleton className="h-20 rounded-hc-lg" />
              </div>
            )}
            {[...(sources ?? []).map(s => s.id), ...removed].map(id => {
              const source = known.get(id);
              return (
                <SourceCard
                  key={id}
                  id={id}
                  name={nameOf(id)}
                  detail={source ? sourceDetail(source) : null}
                  source={source}
                  accounts={(accounts ?? []).filter(a => a.sourceId === id)}
                  state={taskStates.get(id)}
                  lastRun={previous.get(id)}
                  selected={!leftOut.has(id)}
                  locked={locked}
                  onSelect={include => setSelected(id, include)}
                  onRunAgain={canStart ? () => start([id], false) : null}
                  send={send}
                  onEnterCode={() =>
                    setPostponed(ids => new Set([...ids].filter(other => other !== id)))
                  }
                />
              );
            })}
          </section>
        </>
      )}

      {askedFor !== undefined && (
        <OtpDialog
          key={askedFor}
          bank={known.has(askedFor) ? SOURCE_LABELS[known.get(askedFor)!.type] : 'the bank'}
          source={known.get(askedFor)?.nickname || null}
          onSubmit={otp => {
            send({ type: 'otp-submit', sourceId: askedFor, otp });
            otpSubmitted(askedFor);
          }}
          onClose={() => setPostponed(ids => new Set([...ids, askedFor]))}
        />
      )}
    </div>
  );
}
