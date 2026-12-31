import { useState, type ReactElement } from 'react';
import { FileDown, Send, X } from 'lucide-react';
import { NetSuitePaymentBatchStatus, NetSuitePaymentMethod } from '../../../gql/schema-types.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { downloadEncodedFile } from '../../../helpers/payroll.js';
import {
  useCancelNetSuitePaymentBatch,
  useCreateNetSuitePaymentFile,
  usePostNetSuitePaymentBatch,
  type NetSuitePaymentFile,
} from '../../../hooks/use-netsuite-payments.js';
import { t, tc } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import type { NetsuitePaymentsBatchesQuery$data } from '../../../relay/__generated__/NetsuitePaymentsBatchesQuery.graphql.js';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../ui/alert-dialog.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Spinner } from '../../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { formatNetSuiteAmount, formatNetSuiteTotals } from '../amounts.js';
import { NetSuiteLink } from '../netsuite-parts.js';
import { PAYABLE_TYPE_LABELS } from './payment-model.js';

export type Batch = NetsuitePaymentsBatchesQuery$data['netSuitePaymentBatches'][number];

const STATUS_BADGES: Record<NetSuitePaymentBatchStatus, { label: string; className: string }> = {
  [NetSuitePaymentBatchStatus.Draft]: {
    label: t('Not paid yet'),
    className: 'bg-gray-200 text-gray-800',
  },
  [NetSuitePaymentBatchStatus.FileCreated]: {
    label: t('The file was made'),
    className: 'bg-blue-100 text-blue-900',
  },
  [NetSuitePaymentBatchStatus.Posted]: {
    label: t('Paid, and NetSuite knows'),
    className: 'bg-green-100 text-green-900',
  },
  [NetSuitePaymentBatchStatus.Cancelled]: {
    label: t('Cancelled'),
    className: 'bg-gray-100 text-gray-600',
  },
};

/** The rest was given up, and is not on its way to NetSuite any more */
const PARTLY_PAID_BADGE = {
  label: t('Paid in part, the rest was given up'),
  className: 'bg-amber-100 text-amber-900',
};

/** The payment batches, the latest first, each with what is next to do about it. */
export function Batches({
  batches,
  onChange,
}: {
  batches: readonly Batch[];
  onChange: () => void;
}): ReactElement {
  const [asked, setAsked] = useState<{ action: 'post' | 'cancel'; batch: Batch } | null>(null);
  const [file, setFile] = useState<NetSuitePaymentFile | null>(null);
  const { fetching: making, createNetSuitePaymentFile } = useCreateNetSuitePaymentFile();
  const { fetching: posting, postNetSuitePaymentBatch } = usePostNetSuitePaymentBatch();
  const { fetching: cancelling, cancelNetSuitePaymentBatch } = useCancelNetSuitePaymentBatch();
  const busy = making || posting || cancelling;
  const isRest = !!asked && isPartlyPosted(asked.batch);

  async function makeFile(batch: Batch): Promise<void> {
    const answer = await createNetSuitePaymentFile(batch.id);
    if (answer) {
      downloadEncodedFile(answer);
      onChange();
      if (answer.warnings.length > 0) {
        setFile(answer);
      }
    }
  }

  async function confirm(): Promise<void> {
    if (!asked) {
      return;
    }
    const { action, batch } = asked;
    const isDone =
      action === 'post'
        ? await postNetSuitePaymentBatch(batch.id)
        : await cancelNetSuitePaymentBatch(batch.id);
    if (isDone) {
      onChange();
    }
  }

  return (
    <>
      {batches.map(batch => (
        <BatchCard
          key={batch.id}
          batch={batch}
          busy={busy}
          making={making}
          onFile={() => void makeFile(batch)}
          onPost={() => setAsked({ action: 'post', batch })}
          onCancel={() => setAsked({ action: 'cancel', batch })}
        />
      ))}
      <AlertDialog open={!!asked} onOpenChange={open => !open && setAsked(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asked?.action === 'cancel'
                ? isRest
                  ? t('Give up the rest of {name}?', { name: asked.batch.name })
                  : t('Cancel {name}?', { name: asked.batch.name })
                : t('Was {name} paid?', { name: asked?.batch.name ?? '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asked?.action === 'cancel'
                ? isRest
                  ? t(
                      'NetSuite keeps the payments it has. The rest shows up again as open, so if the bank already paid it, enter that payment in NetSuite by hand.',
                    )
                  : t(
                      'What is in it shows up again as open. If its file is already at the bank, cancel it there too, and if the bank already paid it, enter the payment in NetSuite by hand.',
                    )
                : t(
                    'NetSuite gets one payment for each payee against its open bills, with the tax that was withheld. Do this after the bank paid.',
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Back')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirm()}>
              {asked?.action === 'cancel'
                ? isRest
                  ? t('Give up the rest')
                  : t('Cancel the batch')
                : t('Yes, tell NetSuite')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {file && <WarningsDialog file={file} onClose={() => setFile(null)} />}
    </>
  );
}

/** NetSuite has some of its payments, and refused or never got the others */
function isPartlyPosted({ items }: Batch): boolean {
  return items.some(({ paymentUrl }) => !!paymentUrl);
}

function BatchCard({
  batch,
  busy,
  making,
  onFile,
  onPost,
  onCancel,
}: {
  batch: Batch;
  busy: boolean;
  making: boolean;
  onFile: () => void;
  onPost: () => void;
  onCancel: () => void;
}): ReactElement {
  const isOpen =
    batch.status === NetSuitePaymentBatchStatus.Draft ||
    batch.status === NetSuitePaymentBatchStatus.FileCreated;
  const isFile = batch.method === NetSuitePaymentMethod.Masav;
  const isRest = isPartlyPosted(batch);
  const isPosted = batch.status === NetSuitePaymentBatchStatus.Posted;
  const badge =
    isPosted && batch.items.some(({ paymentUrl }) => !paymentUrl)
      ? PARTLY_PAID_BADGE
      : STATUS_BADGES[batch.status];
  const withheld = batch.totals.filter(total => total.withheld > 0);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="flex flex-wrap items-center gap-2">
              <bdi>{batch.name}</bdi>
              <Badge variant="outline" className={`border-transparent ${badge.className}`}>
                {badge.label}
              </Badge>
            </CardTitle>
            <CardDescription>
              {t('{total} on {date}', {
                total: formatNetSuiteTotals(batch.totals),
                date: formatTimelessDate(batch.paymentDate as TimelessDateString),
              })}
              {withheld.length > 0 &&
                ` · ${t('{total} withheld', {
                  total: formatNetSuiteTotals(
                    withheld.map(total => ({ amount: total.withheld, currency: total.currency })),
                  ),
                })}`}
            </CardDescription>
          </div>
          {isOpen && (
            <div className="flex flex-wrap gap-2">
              {isFile && (
                <Button
                  variant={
                    batch.status === NetSuitePaymentBatchStatus.Draft ? 'default' : 'outline'
                  }
                  disabled={busy}
                  onClick={onFile}
                >
                  {making ? <Spinner /> : <FileDown className="size-4" />}
                  {batch.fileCreatedAt ? t('Download the file again') : t('Make the bank file')}
                </Button>
              )}
              <Button
                variant={
                  isFile && batch.status === NetSuitePaymentBatchStatus.Draft
                    ? 'outline'
                    : 'default'
                }
                disabled={busy}
                onClick={onPost}
              >
                <Send className="size-4 rtl:-scale-x-100" />
                {isRest ? t('Send the rest to NetSuite') : t('It was paid')}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={onCancel}>
                <X className="size-4" />
                {isRest ? t('Give up the rest') : t('Cancel the batch')}
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Payee')}</TableHead>
              <TableHead>{t('For')}</TableHead>
              <TableHead>{t('Bank account')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Withheld')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Transfer')}</TableHead>
              <TableHead>{t('Payment in NetSuite')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batch.items.map(item => (
              <TableRow key={item.id}>
                <TableCell className="font-medium">
                  <span dir="auto">{item.legalName ?? item.entityName}</span>
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap items-center gap-x-2">
                    {PAYABLE_TYPE_LABELS[item.type]}
                    <NetSuiteLink url={item.netSuiteUrl} label={item.number} />
                  </span>
                </TableCell>
                <TableCell>
                  <bdi>{item.bankAccount ?? '–'}</bdi>
                </TableCell>
                <TableCell className="text-end rtl:text-start">
                  <bdi dir="ltr">
                    {item.withheld > 0
                      ? `${formatNetSuiteAmount(item.withheld, item.currency)} (${item.withholdingRate}%)`
                      : '–'}
                  </bdi>
                </TableCell>
                <TableCell className="text-end rtl:text-start font-medium">
                  <bdi dir="ltr">{formatNetSuiteAmount(item.amount, item.currency)}</bdi>
                </TableCell>
                <TableCell className="whitespace-normal">
                  {item.paymentUrl ? (
                    <NetSuiteLink url={item.paymentUrl} label={t('Open the payment')} />
                  ) : isPosted ? (
                    t('None, it was given up')
                  ) : item.error ? (
                    <span className="text-red-800">{serverText(item.error)}</span>
                  ) : (
                    '–'
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function WarningsDialog({
  file,
  onClose,
}: {
  file: NetSuitePaymentFile;
  onClose: () => void;
}): ReactElement {
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Check before you upload the file')}</DialogTitle>
          <DialogDescription>
            <bdi>{file.fileName}</bdi>
          </DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {file.warnings.map(warning => (
            <li key={warning}>{serverText(warning)}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {tc('button', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
