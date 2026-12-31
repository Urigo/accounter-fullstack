import { useEffect, useState, type ReactElement } from 'react';
import { ChevronDown, History as HistoryIcon } from 'lucide-react';
import type { RunRecord, SourceRunRecord } from '../../shared/types.js';
import {
  Button,
  Card,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/accounter.js';
import { Banner, PageHead, Status, type Tone } from '../components/honeycomb.js';
import { TextLink } from '../components/text-link.js';
import { capitalize, formatDuration, formatMoment, plural } from '../lib/format.js';
import { screenHref } from '../lib/screens.js';
import { SOURCE_LABELS, type SourceType } from '../lib/source-types.js';
import type { HistoryState } from '../lib/use-history.js';

const STATUS: Record<SourceRunRecord['status'], { tone: Tone; label: string }> = {
  done: { tone: 'success', label: 'Done' },
  error: { tone: 'danger', label: 'Failed' },
  blocked: { tone: 'warning', label: 'Stopped' },
};

const count = (n: number) => n.toLocaleString('en-US');

/** A source without a nickname is recorded by its id, which would say nothing here. */
function recordedName({ nickname, sourceId, sourceType }: SourceRunRecord): string {
  const bank = SOURCE_LABELS[sourceType as SourceType] ?? sourceType;
  return nickname && nickname !== sourceId ? nickname : bank;
}

/** What became of a source, beside its counts: why it ended, or what each business got. */
function Outcome({ source }: { source: SourceRunRecord }): ReactElement | null {
  if (source.status === 'blocked') {
    const accounts = source.blockedAccounts ?? [];
    return <>No business was chosen for {accounts.join(', ') || 'some of its accounts'}</>;
  }
  if (source.error) return <>{source.error}</>;
  if ((source.businesses?.length ?? 0) < 2) return null;
  return <>{source.businesses!.map(b => `${b.name}: ${count(b.inserted)} new`).join(' · ')}</>;
}

function Run({ record }: { record: RunRecord }): ReactElement {
  const [open, setOpen] = useState(false);
  const { sources, startedAt, completedAt, totalInserted, totalSkipped } = record;
  const duration = Date.parse(completedAt) - Date.parse(startedAt);
  const unfinished = sources.filter(s => s.status !== 'done').length;

  return (
    <li>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="hc-focus flex w-full cursor-pointer items-center gap-4 rounded-hc-sm px-4 py-3 text-start text-sm hover:bg-hc-hover sm:gap-6">
          {/* In a narrow window the status goes under the time, and the counts stay beside both. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <span className="basis-44">
              <span className="font-semibold">{capitalize(formatMoment(startedAt))}</span>
              <span className="block text-hc-fg-2">
                {plural(sources.length, 'source')} in {formatDuration(duration)}
              </span>
            </span>
            <Status tone={unfinished > 0 ? 'danger' : 'success'}>
              {unfinished > 0 ? `${unfinished} of ${sources.length} not finished` : 'Done'}
            </Status>
          </span>
          <span className="w-24 shrink-0 text-end tabular-nums">
            <span className={cn(totalInserted > 0 && 'font-semibold')}>
              {count(totalInserted)} new
            </span>
            <span className="block text-hc-fg-3">{count(totalSkipped)} known</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-hc-fg-3 transition-transform',
              open && 'rotate-180',
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="px-4 pb-4">
          <div className="overflow-hidden rounded-hc-md border border-hc-line-subtle">
            <Table aria-label={`Sources of the run of ${formatMoment(startedAt)}`}>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-end">New</TableHead>
                  <TableHead className="text-end">Known</TableHead>
                  <TableHead>
                    <span className="sr-only">Details</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map(source => (
                  <TableRow key={source.sourceId}>
                    <TableCell className="font-medium">{recordedName(source)}</TableCell>
                    <TableCell>
                      <Status tone={STATUS[source.status].tone}>
                        {STATUS[source.status].label}
                      </Status>
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {count(source.inserted)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums text-hc-fg-2">
                      {count(source.skipped)}
                    </TableCell>
                    <TableCell className="min-w-56 text-hc-fg-2 wrap-anywhere">
                      <Outcome source={source} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** The runs the app remembers, the latest first. */
export function History({ history }: { history: HistoryState }): ReactElement {
  const { records, persisted, error, reload } = history;
  // Another tab may have run something since the last reading.
  useEffect(reload, [reload]);

  return (
    <div className="space-y-6">
      <PageHead title="History">What each run brought in, the latest first.</PageHead>

      {error && (
        <Banner
          tone="danger"
          role="alert"
          title={error}
          actions={
            <Button size="sm" variant="outline" onClick={reload}>
              Try again
            </Button>
          }
        />
      )}
      {records && !persisted && (
        <Banner tone="neutral" title="Only this session’s runs are listed">
          To keep them after it, turn on “Keep the history in a file” in{' '}
          <TextLink href={screenHref('settings')}>Settings</TextLink>.
        </Banner>
      )}

      {!records && !error && (
        <div aria-busy="true" aria-label="Loading the history">
          <Skeleton className="h-48 rounded-hc-lg" />
        </div>
      )}
      {records?.length === 0 && (
        <Empty className="border border-dashed border-hc-line">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No runs yet</EmptyTitle>
            <EmptyDescription>A run is listed here once it ends.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {records && records.length > 0 && (
        <Card className="rounded-hc-lg p-1">
          <ul aria-label="Runs" className="divide-y divide-hc-line-subtle">
            {records.map(record => (
              <Run key={record.id} record={record} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
