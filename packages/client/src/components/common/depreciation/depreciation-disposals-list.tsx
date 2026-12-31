import { useState, type ReactElement } from 'react';
import { Edit, Trash } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { DepreciationDisposalType } from '../../../gql/schema-types.js';
import { formatTimelessDate } from '../../../helpers/dates.js';
import { formatStringifyAmount } from '../../../helpers/numbers.js';
import { useDeleteDepreciationDisposal } from '../../../hooks/use-delete-depreciation-disposal.js';
import { t } from '../../../i18n/index.js';
import type {
  DepreciationDisposalsList_disposals$data,
  DepreciationDisposalsList_disposals$key,
} from '../../../relay/__generated__/DepreciationDisposalsList_disposals.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { Button } from '../../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ConfirmationModal, Tooltip } from '../index.js';
import { DepreciationDisposalModal, REFUND_MODE_LABELS } from './depreciation-disposal-modal.js';

const disposalsFragment = graphql`
  fragment DepreciationDisposalsList_disposals on DepreciationDisposal @relay(plural: true) {
    id
    type
    refundMode
    disposalDate
    description
    depreciationRecord {
      id
      chargeId
      charge {
        id
        userDescription
      }
      amount {
        currency
      }
    }
    charge {
      id
    }
    disposedCost {
      raw
    }
    originalAmount {
      raw
      formatted
    }
    proceeds {
      raw
    }
    accumulatedDepreciation {
      raw
    }
    netBookValue {
      raw
    }
    gainLoss {
      raw
    }
    costReduction {
      raw
    }
    depreciationCorrection {
      raw
    }
  }
`;

type Disposal = DepreciationDisposalsList_disposals$data[number];

const TYPE_LABELS: Record<DepreciationDisposalType, string> = {
  SALE: t('Sale'),
  COST_REFUND: t('Cost refund'),
  WRITE_OFF: t('Write-off'),
};

const amount = (value: number) =>
  value < 0 ? `(${formatStringifyAmount(-value, 0)})` : formatStringifyAmount(value, 0);

type Props = {
  disposals: DepreciationDisposalsList_disposals$key;
  /** Show which asset each disposal belongs to (on the sale / refund charge) */
  showAsset?: boolean;
  onChange?: () => void;
};

/**
 * An asset's disposals (sales and write-offs, with book value and gain or loss) and its cost
 * refunds (cost corrections, with their mode and depreciation correction), in separate tables.
 */
export function DepreciationDisposalsList({
  disposals: rawDisposals,
  showAsset,
  onChange,
}: Props): ReactElement | null {
  const all = useFragment(disposalsFragment, rawDisposals);
  const [editing, setEditing] = useState<Disposal | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const { deleteDepreciationDisposal } = useDeleteDepreciationDisposal();

  if (all.length === 0) {
    return null;
  }
  const disposals = all.filter(disposal => disposal.type !== DepreciationDisposalType.CostRefund);
  const refunds = all.filter(disposal => disposal.type === DepreciationDisposalType.CostRefund);

  const assetCell = (disposal: Disposal) =>
    showAsset && (
      <TableCell>
        <Link
          className="underline"
          to={ROUTES.CHARGES.DETAIL(disposal.depreciationRecord.chargeId)}
        >
          {disposal.depreciationRecord.charge.userDescription ?? t('Asset')}
        </Link>
      </TableCell>
    );

  /** The label, linked to the charge carrying the money (except on that charge itself) */
  const labelCell = (disposal: Disposal, label: string) => (
    <TableCell>
      {disposal.charge && !showAsset ? (
        <Link className="underline" to={ROUTES.CHARGES.DETAIL(disposal.charge.id)}>
          {label}
        </Link>
      ) : (
        label
      )}
      {disposal.description && (
        <span className="block text-xs text-muted-foreground">{disposal.description}</span>
      )}
    </TableCell>
  );

  const actionsCell = (disposal: Disposal, noun: string) => (
    <TableCell className="whitespace-nowrap">
      <Tooltip content={t('Edit {noun}', { noun })}>
        <Button
          variant="outline"
          size="icon"
          className="size-7.5"
          onClick={event => {
            event.stopPropagation();
            setEditing(disposal);
          }}
        >
          <Edit className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content={t('Delete {noun}', { noun })}>
        <Button
          variant="outline"
          size="icon"
          className="size-7.5 text-red-500"
          onClick={event => {
            event.stopPropagation();
            setDeleting(disposal.id);
          }}
        >
          <Trash className="size-4" />
        </Button>
      </Tooltip>
    </TableCell>
  );

  return (
    <>
      {disposals.length > 0 && (
        <Table className="border text-sm">
          <TableHeader>
            <TableRow>
              {showAsset && <TableHead>{t('Asset')}</TableHead>}
              <TableHead>{t('Date')}</TableHead>
              <TableHead>{t('Type')}</TableHead>
              <TableHead>{t('Disposed Cost')}</TableHead>
              <TableHead>{t('Accumulated Depreciation')}</TableHead>
              <TableHead>{t('Net Book Value')}</TableHead>
              <TableHead>{t('Proceeds')}</TableHead>
              <TableHead>{t('Gain / (Loss)')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {disposals.map(disposal => (
              <TableRow key={disposal.id}>
                {assetCell(disposal)}
                <TableCell>{formatTimelessDate(disposal.disposalDate, 'dd/MM/yyyy')}</TableCell>
                {labelCell(disposal, TYPE_LABELS[disposal.type])}
                <TableCell>
                  <bdi dir="ltr">{amount(disposal.disposedCost.raw)}</bdi>
                </TableCell>
                <TableCell>
                  <bdi dir="ltr">{amount(disposal.accumulatedDepreciation.raw)}</bdi>
                </TableCell>
                <TableCell>
                  <bdi dir="ltr">{amount(disposal.netBookValue.raw)}</bdi>
                </TableCell>
                <TableCell>
                  <bdi dir="ltr">{amount(disposal.proceeds.raw)}</bdi>
                </TableCell>
                <TableCell>
                  <bdi dir="ltr">{amount(disposal.gainLoss.raw)}</bdi>
                </TableCell>
                {actionsCell(disposal, t('disposal'))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {refunds.length > 0 && (
        <Table className="border text-sm">
          <TableHeader>
            <TableRow>
              {showAsset && <TableHead>{t('Asset')}</TableHead>}
              <TableHead>{t('Refund Date')}</TableHead>
              <TableHead>{t('Cost Refund Mode')}</TableHead>
              <TableHead>{t('Cost Reduction')}</TableHead>
              <TableHead>{t('Depreciation Correction (Income)')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {refunds.map(refund => (
              <TableRow key={refund.id}>
                {assetCell(refund)}
                <TableCell>{formatTimelessDate(refund.disposalDate, 'dd/MM/yyyy')}</TableCell>
                {labelCell(refund, REFUND_MODE_LABELS[refund.refundMode ?? 'FROM_ACTIVATION'])}
                <TableCell>
                  <bdi dir="ltr">{amount(refund.costReduction.raw)}</bdi>
                  {refund.originalAmount && (
                    <span className="ms-1 text-xs text-muted-foreground">
                      (<bdi dir="ltr">{refund.originalAmount.formatted}</bdi>)
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <bdi dir="ltr">{amount(refund.depreciationCorrection.raw)}</bdi>
                </TableCell>
                {actionsCell(refund, t('cost refund'))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && (
        <DepreciationDisposalModal
          opened
          close={() => setEditing(null)}
          onDone={onChange}
          assetCurrency={editing.depreciationRecord.amount.currency}
          disposal={{
            id: editing.id,
            depreciationRecordId: editing.depreciationRecord.id,
            type: editing.type,
            disposalDate: editing.disposalDate,
            disposedCost: editing.disposedCost.raw,
            originalAmount: editing.originalAmount?.raw,
            proceeds: editing.proceeds.raw,
            refundMode: editing.refundMode,
            chargeId: editing.charge?.id,
            description: editing.description,
          }}
        />
      )}
      <ConfirmationModal
        open={!!deleting}
        setOpen={open => {
          if (!open) setDeleting(null);
        }}
        onConfirm={async () => {
          if (deleting) {
            await deleteDepreciationDisposal({ id: deleting });
            setDeleting(null);
            onChange?.();
          }
        }}
        title={t('Delete this asset disposal?')}
      />
    </>
  );
}
