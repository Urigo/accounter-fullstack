import type { ReactElement } from 'react';
import { RotateCcw } from 'lucide-react';
import { Link } from 'react-router';
import type { DocumentType } from '../../../../gql/schema-types.js';
import { productName, standardPlan } from '../../../../helpers/contracts.js';
import { formatTimelessDate, type TimelessDateString } from '../../../../helpers/dates.js';
import { getDocumentNameFromType } from '../../../../helpers/documents.js';
import { inOneLine, t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { ROUTES } from '../../../../router/routes.js';
import { draftAmount } from '../../../common/documents/issue-review/draft-amount.js';
import type { PreviewDocumentInput } from '../../../common/forms/issue-document/types/document.js';
import { wholeAmount } from '../../../contracts/contracts-totals.js';
import { Preview } from '../../../documents-table/cells/preview.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { canIssue, notesOf, type ContractBilling } from './billing-model.js';
import { EditIssueDocumentModal } from './edit-issue-document-modal.js';

/** What a phone has no room for as columns. */
const WIDE_ONLY = 'hidden md:table-cell';
const AMOUNT = 'text-end rtl:text-start tabular-nums';
const CLIENT = 'whitespace-normal md:max-w-64';

function Client({
  row: { contract },
  issueMonth,
  row,
}: {
  row: ContractBilling;
  issueMonth: string;
}): ReactElement {
  const { id, name } = contract.client.originalBusiness;
  return (
    <>
      <Link
        to={ROUTES.BUSINESSES.DETAIL(id)}
        dir="auto"
        className="block font-medium hover:underline max-md:wrap-anywhere md:truncate rtl:text-right"
        title={name}
      >
        {name}
      </Link>
      <span className="block text-xs text-muted-foreground">
        {inOneLine([
          contract.product && productName(contract.product),
          contract.plan && standardPlan(contract.plan),
        ])}
      </span>
      {notesOf(row, issueMonth).map(({ text, warning }) => (
        <span
          key={text}
          className={cn('block text-xs', warning ? 'text-hc-warning' : 'text-muted-foreground')}
        >
          {text}
        </span>
      ))}
    </>
  );
}

function IssuedDocuments({ documents }: Pick<ContractBilling, 'documents'>): ReactElement {
  return (
    <div className="flex flex-col gap-1">
      {documents.map(document => {
        const name = `${getDocumentNameFromType(document.documentType as DocumentType)} ${document.serialNumber ?? ''}`;
        return (
          <div key={document.id} className="flex items-center gap-2 text-sm">
            <Preview document={{ image: document.image ?? null }} className="h-9 w-7 shrink-0" />
            <div>
              {document.charge ? (
                <Link to={ROUTES.CHARGES.DETAIL(document.charge.id)} className="hover:underline">
                  {name}
                </Link>
              ) : (
                name
              )}
              <span className="block text-xs text-muted-foreground tabular-nums">
                {document.date && formatTimelessDate(document.date as TimelessDateString)}
                {document.issuedDocumentInfo?.status === 'OPEN' && ` · ${t('Open')}`}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

type OutstandingProps = {
  rows: readonly ContractBilling[];
  issueMonth: string;
  drafts: ReadonlyMap<string, PreviewDocumentInput>;
  isEdited: (id: string) => boolean;
  onEdit: (id: string, draft: PreviewDocumentInput) => void;
  /** Back to the document the contract asks for. */
  onReset: (id: string) => void;
  selected: ReadonlySet<string>;
  allSelected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  onSelectAll: (selected: boolean) => void;
  disabled: boolean;
};

/** The documents still to issue, each to look at, change or leave out. */
export function OutstandingTable({
  rows,
  issueMonth,
  drafts,
  isEdited,
  onEdit,
  onReset,
  selected,
  allSelected,
  onSelect,
  onSelectAll,
  disabled,
}: OutstandingProps): ReactElement {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8 ps-3">
              <Checkbox
                aria-label={t('Select all')}
                disabled={disabled}
                checked={allSelected}
                onCheckedChange={() => onSelectAll(!allSelected)}
              />
            </TableHead>
            <TableHead>{t('Client')}</TableHead>
            <TableHead className={WIDE_ONLY}>{t('Document')}</TableHead>
            <TableHead className={AMOUNT}>{t('Amount')}</TableHead>
            <TableHead className={WIDE_ONLY}>{t('Remark')}</TableHead>
            <TableHead className={WIDE_ONLY}>{t('Recipients')}</TableHead>
            <TableHead className="md:w-20" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => {
            const { id, contract, documents } = row;
            const { name } = contract.client.originalBusiness;
            const draft = drafts.get(id);
            const amount = draft ? draftAmount(draft) : contract.amount;
            const emails = draft?.client?.emails ?? [];
            return (
              <TableRow
                key={id}
                data-billing={contract.id}
                data-state={selected.has(id) ? 'selected' : undefined}
              >
                <TableCell className="ps-3">
                  <Checkbox
                    aria-label={t('Select {name}', { name })}
                    disabled={disabled || !draft || !canIssue(row)}
                    checked={selected.has(id)}
                    onCheckedChange={() => onSelect(id, !selected.has(id))}
                  />
                </TableCell>
                {/* On a phone, what the other columns leave */}
                <TableCell className={cn(CLIENT, 'max-md:w-full max-md:max-w-0')}>
                  <Client row={row} issueMonth={issueMonth} />
                </TableCell>
                <TableCell className={cn(WIDE_ONLY, 'whitespace-normal')}>
                  {draft && (
                    <>
                      {getDocumentNameFromType(draft.type)}
                      <bdi className="block text-xs text-muted-foreground rtl:text-right">
                        {draft.description}
                      </bdi>
                    </>
                  )}
                  {documents.length > 0 && (
                    <div className="mt-1">
                      <IssuedDocuments documents={documents} />
                    </div>
                  )}
                </TableCell>
                <TableCell className={AMOUNT}>
                  <bdi dir="ltr">{wholeAmount(amount)}</bdi>
                  {isEdited(id) && (
                    <Badge variant="outline" className="ms-2">
                      {t('Edited')}
                    </Badge>
                  )}
                </TableCell>
                <TableCell
                  className={cn(
                    WIDE_ONLY,
                    'max-w-72 whitespace-pre-line text-xs text-muted-foreground',
                  )}
                >
                  <bdi className="line-clamp-3 rtl:text-right" title={draft?.remarks ?? undefined}>
                    {draft?.remarks}
                  </bdi>
                </TableCell>
                <TableCell className={cn(WIDE_ONLY, 'text-xs text-muted-foreground')}>
                  {emails.map(email => (
                    <bdi key={email} className="block rtl:text-right">
                      {email}
                    </bdi>
                  ))}
                  {draft && emails.length === 0 && t('The address in Green Invoice')}
                </TableCell>
                <TableCell>
                  {draft && canIssue(row) && (
                    <div className="flex justify-end gap-1">
                      {isEdited(id) && (
                        <Button
                          className="size-7.5"
                          variant="ghost"
                          size="icon"
                          disabled={disabled}
                          aria-label={t('Undo the changes')}
                          title={t('Undo the changes')}
                          onClick={() => onReset(id)}
                        >
                          <RotateCcw className="size-4" />
                        </Button>
                      )}
                      {/* Mounted again when the document changes, as it keeps its own copy. */}
                      <EditIssueDocumentModal
                        key={String(isEdited(id))}
                        draft={draft}
                        onApprove={document => onEdit(id, document)}
                      />
                    </div>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** What the clients were billed for the month. On a phone, the client goes above the document. */
export function IssuedTable({
  rows,
  issueMonth,
}: {
  rows: readonly ContractBilling[];
  issueMonth: string;
}): ReactElement {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader className="max-md:hidden">
          <TableRow>
            <TableHead className="ps-3">{t('Client')}</TableHead>
            <TableHead>{t('Document')}</TableHead>
            <TableHead className={AMOUNT}>{t('Amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => (
            <TableRow
              key={row.id}
              data-billing={row.contract.id}
              className="max-md:grid max-md:grid-cols-[1fr_auto]"
            >
              <TableCell className={cn(CLIENT, 'ps-3 max-md:col-span-2 max-md:pb-0')}>
                <Client row={row} issueMonth={issueMonth} />
              </TableCell>
              <TableCell className="max-md:ps-3 max-md:whitespace-normal">
                <IssuedDocuments documents={row.documents} />
              </TableCell>
              <TableCell className={AMOUNT}>
                {/* As tall as the documents beside them */}
                <div className="flex flex-col gap-1">
                  {row.documents.map(({ id, amount }) => (
                    <bdi key={id} dir="ltr" className="block text-end leading-9">
                      {amount && wholeAmount(amount)}
                    </bdi>
                  ))}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** The contracts that bill nothing this month, and why. */
export function NotDueList({
  rows,
  issueMonth,
}: {
  rows: readonly ContractBilling[];
  issueMonth: string;
}): ReactElement {
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map(row => (
        <li key={row.id} data-billing={row.contract.id} className="p-3 text-sm">
          <Client row={row} issueMonth={issueMonth} />
        </li>
      ))}
    </ul>
  );
}
