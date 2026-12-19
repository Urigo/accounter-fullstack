import { useState, type ReactElement } from 'react';
import { PanelTopClose, PanelTopOpen } from 'lucide-react';
import type { OnChangeFn, RowSelectionState } from '@tanstack/react-table';
import { Card } from '@/components/ui/card.js';
import type { ChargeRowsTable_charges$key } from '../../../relay/__generated__/ChargeRowsTable_charges.graphql.js';
import { ChargeRowsTable } from '../../../relay/all-charges/charge-rows-table.js';
import { Button } from '../../ui/button.js';

export type ChargesSectionProps = {
  rowSelection: RowSelectionState;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  /** The report changed under a list (a charge deleted): read it again. */
  onReportChanged: () => void;
};

/**
 * One of the report's lists of charges, in a card that folds: the All Charges rows, with their
 * details, their edits and their prefetch.
 */
export function ChargesSection({
  title,
  charges,
  count,
  showExport,
  rowSelection,
  onRowSelectionChange,
  onReportChanged,
}: ChargesSectionProps & {
  title: string;
  charges: ChargeRowsTable_charges$key;
  count: number;
  showExport?: boolean;
}): ReactElement {
  const [isOpened, setIsOpened] = useState(true);
  return (
    <Card className="p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-7.5"
            onClick={(): void => setIsOpened(i => !i)}
            disabled={count === 0}
          >
            {isOpened ? <PanelTopClose className="size-5" /> : <PanelTopOpen className="size-5" />}
          </Button>
          {title}
        </h2>
      </div>
      {isOpened && (
        <ChargeRowsTable
          charges={charges}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          onListChanged={onReportChanged}
          showExport={showExport}
        />
      )}
    </Card>
  );
}
