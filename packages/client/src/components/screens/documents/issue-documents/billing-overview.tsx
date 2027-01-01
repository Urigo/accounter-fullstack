import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { useIssueMonthlyDocuments } from '../../../../hooks/use-issue-monthly-documents.js';
import { useOnDocumentIssued } from '../../../../hooks/use-on-document-issued.js';
import { ltr, t } from '../../../../i18n/index.js';
import type { BillingOverview_billing$key } from '../../../../relay/__generated__/BillingOverview_billing.graphql.js';
import { ROUTES } from '../../../../router/routes.js';
import { convertNewDocumentDraftFragmentIntoPreviewDocumentInput } from '../../../common/forms/issue-document/document-draft.js';
import type { PreviewDocumentInput } from '../../../common/forms/issue-document/types/document.js';
import { ConfirmationModal } from '../../../common/modals/confirmation-modal.js';
import { wholeAmount } from '../../../contracts/contracts-totals.js';
import { Button } from '../../../ui/button.js';
import { Spinner } from '../../../ui/spinner.js';
import { canIssue, groupBilling, isSelectedAtFirst, totalOf } from './billing-model.js';
import { IssuedTable, NotDueList, OutstandingTable } from './billing-tables.js';

type Props = {
  billing: BillingOverview_billing$key;
  /** Reads the month again, once documents were issued. */
  reload: () => void;
  /** Nothing can be issued until the answer says what already was. */
  reloading: boolean;
};

/** One month's billing. Documents are chosen, looked over and issued together. */
export function BillingOverview({ billing: billingKey, reload, reloading }: Props): ReactElement {
  const billing = useFragment(
    graphql`
      fragment BillingOverview_billing on ContractsBilling {
        issueMonth
        documentsDate
        contracts {
          id
          status
          contract {
            id
            billingCycle
            product
            plan
            startDate
            endDate
            issueBlocker
            amount {
              raw
              currency
            }
            client {
              id
              originalBusiness {
                id
                name
              }
            }
          }
          documents {
            id
            image
            documentType
            serialNumber
            date
            amount {
              raw
              currency
            }
            issuedDocumentInfo {
              id
              status
            }
            charge {
              id
            }
          }
          draft {
            ...DocumentDraft_draft @relay(mask: false)
          }
        }
      }
    `,
    billingKey,
  );
  const { contracts, issueMonth, documentsDate } = billing;
  const groups = useMemo(() => groupBilling(contracts), [contracts]);

  /** The documents as changed by hand, by the billing's id. */
  const [edited, setEdited] = useState<ReadonlyMap<string, PreviewDocumentInput>>(new Map());
  /** The rows ticked or unticked by hand. */
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());

  const drafts = useMemo(
    () =>
      new Map(
        groups.outstanding.flatMap(({ id, draft }): [string, PreviewDocumentInput][] =>
          draft
            ? [
                [
                  id,
                  edited.get(id) ?? convertNewDocumentDraftFragmentIntoPreviewDocumentInput(draft),
                ],
              ]
            : [],
        ),
      ),
    [groups, edited],
  );
  const selectable = groups.outstanding.filter(row => canIssue(row) && drafts.has(row.id));
  const selected = selectable.filter(row => chosen.get(row.id) ?? isSelectedAtFirst(row));
  const selectedDrafts = selected.map(({ id }) => drafts.get(id)!);

  const { issueDocuments, fetching } = useIssueMonthlyDocuments();
  const issuing = fetching || reloading;
  useOnDocumentIssued(reload);

  const date = formatTimelessDate(documentsDate as TimelessDateString);
  const total = totalOf(selectedDrafts).map(wholeAmount).join(' + ');
  const choose = (rows: readonly { id: string }[], value: boolean) =>
    setChosen(
      current => new Map([...current, ...rows.map(({ id }): [string, boolean] => [id, value])]),
    );

  if (contracts.length === 0) {
    return (
      <div className="space-y-2 rounded-lg border p-10 text-center text-muted-foreground">
        <p>{t('No active contract is billed for this month')}</p>
        <Link to={ROUTES.BUSINESSES.CONTRACTS} className="underline underline-offset-2">
          {t('See the contracts')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <Section
        title={t('To issue')}
        count={groups.outstanding.length}
        note={t('Dated {date}', { date })}
      >
        {groups.outstanding.length > 0 ? (
          <OutstandingTable
            rows={groups.outstanding}
            issueMonth={issueMonth}
            drafts={drafts}
            isEdited={id => edited.has(id)}
            onEdit={(id, draft) => setEdited(current => new Map([...current, [id, draft]]))}
            onReset={id =>
              setEdited(current => new Map([...current].filter(([editedId]) => editedId !== id)))
            }
            selected={new Set(selected.map(({ id }) => id))}
            allSelected={selectable.length > 0 && selected.length === selectable.length}
            onSelect={(id, value) => choose([{ id }], value)}
            onSelectAll={value => choose(selectable, value)}
            disabled={issuing}
          />
        ) : (
          <p className="rounded-lg border p-6 text-center text-muted-foreground">
            {t('Everything was issued for this month')}
          </p>
        )}
      </Section>
      {groups.issued.length > 0 && (
        <Section title={t('Issued')} count={groups.issued.length}>
          <IssuedTable rows={groups.issued} issueMonth={issueMonth} />
        </Section>
      )}
      {groups.notDue.length > 0 && (
        <Section title={t('Not billed for this month')} count={groups.notDue.length} closed>
          <NotDueList rows={groups.notDue} issueMonth={issueMonth} />
        </Section>
      )}
      {selected.length > 0 && (
        <div className="sticky bottom-4 z-10 mx-auto flex items-center gap-3 rounded-lg border bg-card px-4 py-2 shadow-lg">
          <span role="status" className="flex gap-2 text-sm whitespace-nowrap tabular-nums">
            <span>{t('{count} selected', { count: selected.length })}</span>
            {total && (
              <bdi dir="ltr" className="font-medium">
                {total}
              </bdi>
            )}
          </span>
          <ConfirmationModal
            title={
              selected.length === 1
                ? t('Are you sure you want to issue this document?')
                : t('Are you sure you want to issue {count} documents?', { count: selected.length })
            }
            description={
              selected.length === 1
                ? t(
                    '{total}, dated {date}. It is emailed to the client, and cannot be taken back, only credited.',
                    { total: ltr(total), date },
                  )
                : t(
                    '{total} in all, dated {date}. Each one is emailed to its client, and cannot be taken back, only credited.',
                    { total: ltr(total), date },
                  )
            }
            labels={{ cancel: t('Cancel'), confirm: t('Issue') }}
            onConfirm={() => void issueDocuments({ generateDocumentsInfo: selectedDrafts })}
          >
            <Button size="sm" disabled={issuing}>
              {issuing && <Spinner />}
              {selected.length === 1
                ? t('Issue 1 document')
                : t('Issue {count} documents', { count: selected.length })}
            </Button>
          </ConfirmationModal>
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  note,
  closed = false,
  children,
}: {
  title: string;
  count: number;
  note?: string;
  /** Starts folded, behind its heading. */
  closed?: boolean;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(!closed);
  const Chevron = open ? ChevronDown : ChevronRight;
  const heading = (
    <>
      {title} <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
    </>
  );
  return (
    <section className="space-y-2" aria-label={title}>
      <div className="flex items-baseline gap-3">
        <h3 className="text-lg font-semibold">
          {closed ? (
            <button
              type="button"
              aria-expanded={open}
              className="inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setOpen(current => !current)}
            >
              <Chevron className="size-4 rtl:rotate-180" />
              {heading}
            </button>
          ) : (
            heading
          )}
        </h3>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </div>
      {open && children}
    </section>
  );
}
