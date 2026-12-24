import { Fragment, useCallback, useState, type ReactElement } from 'react';
import { PackageMinus } from 'lucide-react';
import { graphql } from 'react-relay';
import { DepreciationType } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import type { DepreciationQuery } from '../../../relay/__generated__/DepreciationQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Tooltip } from '../index.js';
import { AddDepreciationRecord } from './add-depreciation-record.js';
import { DepreciationDisposalModal } from './depreciation-disposal-modal.js';
import { DepreciationDisposalsList } from './depreciation-disposals-list.js';
import { DepreciationRow } from './depreciation-row.js';

const depreciationQuery = graphql`
  query DepreciationQuery($chargeId: UUID!) {
    depreciationRecordsByCharge(chargeId: $chargeId) {
      id
      ...DepreciationRow_record
      amount {
        currency
      }
      remainingCost {
        raw
      }
      disposals {
        id
        ...DepreciationDisposalsList_disposals
      }
    }
  }
`;

interface Props {
  chargeId: string;
  onChange?: () => void;
}

export const Depreciation = ({ chargeId, onChange }: Props): ReactElement => {
  const [{ data, fetching }, refetch] = useSectionQuery<DepreciationQuery>(depreciationQuery, {
    chargeId,
  });

  // There is no normalized cache, so the records list does not refresh on its own after a mutation.
  const onRecordsChange = useCallback(() => {
    void refetch();
    onChange?.();
  }, [refetch, onChange]);

  if (!fetching && !data?.depreciationRecordsByCharge.length) {
    return <AddDepreciationRecord chargeId={chargeId} onAdd={onRecordsChange} />;
  }

  return fetching ? (
    <AccounterBarSpinner className="self-center" />
  ) : (
    <RelayProvider>
      <div className="flex flex-col gap-2 mt-5">
        <Table className="border">
          <TableHeader>
            <TableRow>
              <TableHead>{t('Amount')}</TableHead>
              <TableHead>{t('Activation Date')}</TableHead>
              <TableHead>{t('Category')}</TableHead>
              <TableHead>{t('Type')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.depreciationRecordsByCharge.map(depreciation => (
              <Fragment key={depreciation.id}>
                <DepreciationRow data={depreciation} onChange={onRecordsChange} />
                <TableRow>
                  <TableCell colSpan={5} className="pt-0">
                    <div className="flex flex-col gap-2 ps-4">
                      <DepreciationDisposalsList
                        disposals={depreciation.disposals}
                        onChange={onRecordsChange}
                      />
                      {depreciation.remainingCost.raw > 0 && (
                        <RecordDisposalButton
                          depreciationRecordId={depreciation.id}
                          assetCurrency={depreciation.amount.currency}
                          onDone={onRecordsChange}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              </Fragment>
            ))}
            <TableRow>
              <TableCell colSpan={5}>
                <AddDepreciationRecord chargeId={chargeId} onAdd={onRecordsChange} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </RelayProvider>
  );
};

export const depreciationTypes = Object.entries(DepreciationType).map(([key, value]) => ({
  value,
  label: key,
}));

function RecordDisposalButton({
  depreciationRecordId,
  assetCurrency,
  onDone,
}: {
  depreciationRecordId: string;
  assetCurrency?: string | null;
  onDone?: () => void;
}): ReactElement {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Tooltip content={t('Record a sale, supplier refund or write-off of this asset')}>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={event => {
            event.stopPropagation();
            setOpened(true);
          }}
        >
          <PackageMinus className="size-4" />
          {t('Dispose / refund')}
        </Button>
      </Tooltip>
      {opened && (
        <DepreciationDisposalModal
          opened={opened}
          close={() => setOpened(false)}
          onDone={onDone}
          depreciationRecordId={depreciationRecordId}
          assetCurrency={assetCurrency}
        />
      )}
    </>
  );
}
