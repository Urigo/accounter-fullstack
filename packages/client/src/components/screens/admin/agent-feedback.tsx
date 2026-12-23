import { useContext, useMemo, useState, type ReactElement } from 'react';
import { Check, CheckCheck, RefreshCw, RotateCcw, Search, X } from 'lucide-react';
import {
  AGENT_FEEDBACK_LIMIT,
  useAgentFeedback,
  type AgentFeedbackItem,
} from '@/hooks/use-agent-feedback.js';
import { useSetAgentFeedbackStatus } from '@/hooks/use-set-agent-feedback-status.js';
import { useSessionViewer } from '@/hooks/use-viewer.js';
import { AgentFeedbackKind, AgentFeedbackStatus } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-provider.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';

const KIND_LABELS: Record<AgentFeedbackKind, string> = {
  [AgentFeedbackKind.Bug]: t('Bug'),
  [AgentFeedbackKind.MissingCapability]: t('Missing capability'),
  [AgentFeedbackKind.Confusing]: t('Confusing'),
  [AgentFeedbackKind.Inefficient]: t('Inefficient'),
  [AgentFeedbackKind.Idea]: t('Idea'),
  [AgentFeedbackKind.Praise]: t('Praise'),
};

const KIND_VARIANTS: Record<
  AgentFeedbackKind,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  [AgentFeedbackKind.Bug]: 'destructive',
  [AgentFeedbackKind.MissingCapability]: 'default',
  [AgentFeedbackKind.Confusing]: 'secondary',
  [AgentFeedbackKind.Inefficient]: 'secondary',
  [AgentFeedbackKind.Idea]: 'outline',
  [AgentFeedbackKind.Praise]: 'outline',
};

const STATUS_LABELS: Record<AgentFeedbackStatus, string> = {
  [AgentFeedbackStatus.New]: t('New'),
  [AgentFeedbackStatus.Acknowledged]: t('Acknowledged'),
  [AgentFeedbackStatus.Done]: t('Done'),
  [AgentFeedbackStatus.Dismissed]: t('Dismissed'),
};

/** The tabs, in triage order. `ALL` is the page's own value, not a status. */
const FILTERS = [
  AgentFeedbackStatus.New,
  AgentFeedbackStatus.Acknowledged,
  AgentFeedbackStatus.Done,
  AgentFeedbackStatus.Dismissed,
  'ALL',
] as const;
type Filter = (typeof FILTERS)[number];

/** What a note can be moved to from each state. */
const ACTIONS: Record<
  AgentFeedbackStatus,
  { status: AgentFeedbackStatus; label: string; icon: ReactElement }[]
> = {
  [AgentFeedbackStatus.New]: [
    { status: AgentFeedbackStatus.Acknowledged, label: t('Acknowledge'), icon: <Check /> },
    { status: AgentFeedbackStatus.Done, label: t('Done'), icon: <CheckCheck /> },
    { status: AgentFeedbackStatus.Dismissed, label: t('Dismiss'), icon: <X /> },
  ],
  [AgentFeedbackStatus.Acknowledged]: [
    { status: AgentFeedbackStatus.Done, label: t('Done'), icon: <CheckCheck /> },
    { status: AgentFeedbackStatus.Dismissed, label: t('Dismiss'), icon: <X /> },
  ],
  [AgentFeedbackStatus.Done]: [
    { status: AgentFeedbackStatus.New, label: t('Reopen'), icon: <RotateCcw /> },
  ],
  [AgentFeedbackStatus.Dismissed]: [
    { status: AgentFeedbackStatus.New, label: t('Reopen'), icon: <RotateCcw /> },
  ],
};

/** A `DateTime` is typed as a `Date` but arrives as an ISO string: read either. */
function formatDateTime(value: Date | string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
}

function matches(item: AgentFeedbackItem, search: string): boolean {
  if (!search) {
    return true;
  }
  const needle = search.toLowerCase();
  return [item.summary, item.details ?? '', item.subject ?? '', item.agentName ?? ''].some(value =>
    value.toLowerCase().includes(needle),
  );
}

/** Details longer than this start folded. */
const FOLD_AT = 280;

function Details({ text }: { text: string }): ReactElement {
  const long = text.length > FOLD_AT;
  const [open, setOpen] = useState(false);
  return (
    <div className="text-sm text-muted-foreground">
      <p className="whitespace-pre-wrap break-words">
        {long && !open ? `${text.slice(0, FOLD_AT).trimEnd()}…` : text}
      </p>
      {long && (
        <button
          type="button"
          className="mt-1 text-xs font-medium text-foreground underline-offset-2 hover:underline"
          onClick={() => setOpen(value => !value)}
        >
          {open ? t('Show less') : t('Show more')}
        </button>
      )}
    </div>
  );
}

function FeedbackRow({
  item,
  businessName,
  onStatus,
  updating,
}: {
  item: AgentFeedbackItem;
  businessName: string | null;
  onStatus: (item: AgentFeedbackItem, status: AgentFeedbackStatus) => void;
  updating: boolean;
}): ReactElement {
  return (
    <TableRow data-testid="agent-feedback-row">
      <TableCell className="align-top text-sm">{formatDateTime(item.createdAt)}</TableCell>
      <TableCell className="align-top">
        <Badge variant={KIND_VARIANTS[item.kind]}>{KIND_LABELS[item.kind]}</Badge>
      </TableCell>
      <TableCell className="w-full min-w-64 align-top whitespace-normal">
        <div className="flex flex-col gap-1">
          <span className="font-medium">{item.summary}</span>
          {item.details && <Details text={item.details} />}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {item.subject && <code className="rounded bg-muted px-1 py-0.5">{item.subject}</code>}
            {item.agentName && <span>{t('by {name}', { name: item.agentName })}</span>}
            {businessName && <span>{t('for {name}', { name: businessName })}</span>}
          </div>
        </div>
      </TableCell>
      <TableCell className="align-top">
        <Badge variant={item.status === AgentFeedbackStatus.New ? 'default' : 'secondary'}>
          {STATUS_LABELS[item.status]}
        </Badge>
      </TableCell>
      <TableCell className="align-top">
        <div className="flex flex-col items-end gap-1">
          {ACTIONS[item.status].map(action => (
            <Button
              key={action.status}
              type="button"
              variant="ghost"
              size="sm"
              disabled={updating}
              onClick={() => onStatus(item, action.status)}
            >
              {action.icon}
              {action.label}
            </Button>
          ))}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Super-admin page: the feedback agents sent through the API (`accounter_feedback`), for every
 * business the viewer belongs to, with its triage state. The server refuses the status change to
 * anyone but a super admin; the check here only keeps the screen out of sight.
 *
 * The texts were written by agents. React renders them as text, never as markup.
 */
export function AgentFeedbackScreen(): ReactElement {
  const { viewer, fetching: viewerFetching } = useSessionViewer();
  const isSuperAdmin = viewer?.isSuperAdmin === true;
  const { userContext } = useContext(UserContext);
  const { feedback, fetching, error, refresh } = useAgentFeedback({
    status: null,
    pause: !isSuperAdmin,
  });
  const { setAgentFeedbackStatus } = useSetAgentFeedbackStatus();
  const [filter, setFilter] = useState<Filter>(AgentFeedbackStatus.New);
  const [search, setSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const businessNames = useMemo(() => {
    const memberships = userContext?.context.memberships ?? [];
    return new Map(
      memberships.map(membership => [
        membership.businessId,
        membership.businessName ?? membership.businessId,
      ]),
    );
  }, [userContext]);
  // Naming the business is noise for a viewer of one.
  const showBusiness = businessNames.size > 1;

  const counts = useMemo(() => {
    const result: Record<Filter, number> = {
      [AgentFeedbackStatus.New]: 0,
      [AgentFeedbackStatus.Acknowledged]: 0,
      [AgentFeedbackStatus.Done]: 0,
      [AgentFeedbackStatus.Dismissed]: 0,
      ALL: feedback.length,
    };
    for (const item of feedback) {
      result[item.status] += 1;
    }
    return result;
  }, [feedback]);

  const visible = useMemo(
    () =>
      feedback.filter(
        item => (filter === 'ALL' || item.status === filter) && matches(item, search.trim()),
      ),
    [feedback, filter, search],
  );

  const onStatus = async (item: AgentFeedbackItem, status: AgentFeedbackStatus): Promise<void> => {
    setUpdatingId(item.id);
    try {
      const updated = await setAgentFeedbackStatus({
        id: item.id,
        businessId: item.businessId,
        status,
      });
      if (updated) {
        refresh();
      }
    } finally {
      setUpdatingId(null);
    }
  };

  if (viewerFetching) {
    return <div />;
  }

  if (!isSuperAdmin) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <Alert variant="destructive">
          <AlertTitle>{t('Super-admin access required')}</AlertTitle>
          <AlertDescription>
            {t('Only platform super-admins can triage agent feedback.')}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <PageLayout
      title={t('Agent feedback')}
      description={t(
        'What AI agents reported about the API: missing capabilities, confusing descriptions, bugs and ideas. Agents are asked not to include financial or personal data.',
      )}
      headerActions={
        <Button type="button" variant="outline" onClick={refresh} disabled={fetching}>
          <RefreshCw className="size-4" />
          {t('Refresh')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Tabs value={filter} onValueChange={value => setFilter(value as Filter)}>
            <TabsList>
              {FILTERS.map(value => (
                <TabsTrigger key={value} value={value}>
                  {value === 'ALL' ? t('All') : STATUS_LABELS[value]}
                  <span className="ms-1 tabular-nums text-muted-foreground">{counts[value]}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="relative w-full max-w-sm">
            <Search className="absolute start-2 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="ps-8"
              placeholder={t('Search summary, details, subject or agent')}
              aria-label={t('Search feedback')}
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </div>
        </div>

        {feedback.length >= AGENT_FEEDBACK_LIMIT && (
          <p className="text-sm text-muted-foreground">
            {t('Showing the latest {limit} notes. Older ones are not listed.', {
              limit: AGENT_FEEDBACK_LIMIT,
            })}
          </p>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('Could not load agent feedback')}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}

        {fetching && feedback.length === 0 ? (
          <div className="flex justify-center py-10">
            <AccounterBarSpinner />
          </div>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Received')}</TableHead>
                  <TableHead>{t('Kind')}</TableHead>
                  <TableHead>{t('Feedback')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  <TableHead className="text-end">{t('Actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                      {feedback.length === 0
                        ? t('No agent has sent feedback yet.')
                        : t('No feedback matches.')}
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map(item => (
                    <FeedbackRow
                      key={item.id}
                      item={item}
                      businessName={
                        showBusiness
                          ? (businessNames.get(item.businessId) ?? item.businessId)
                          : null
                      }
                      onStatus={(row, status) => void onStatus(row, status)}
                      updating={updatingId === item.id}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
