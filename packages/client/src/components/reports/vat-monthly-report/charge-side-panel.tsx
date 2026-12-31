import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { t } from '../../../i18n/index.js';
import { useRefreshCharge } from '../../../relay/all-charges/charges-list.js';
import { RowExpansion } from '../../../relay/all-charges/row-expansion.js';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet.js';

const OpenChargeContext = createContext<(chargeId: string) => void>(() => undefined);

/** Opens a charge in the report's side panel. */
export function useOpenChargePanel(): (chargeId: string) => void {
  return useContext(OpenChargeContext);
}

/**
 * A charge opened over the report, in a panel on the right: its documents, transactions, ledger
 * and edits, as All Charges shows them when a row opens. The report stays where it was scrolled.
 */
export function ChargeSidePanel({
  onReportChanged,
  children,
}: {
  /** A charge was deleted from the panel: the report reads its lists again. */
  onReportChanged: () => void;
  children: ReactNode;
}): ReactElement {
  const [chargeId, setChargeId] = useState<string | null>(null);
  const refreshCharge = useRefreshCharge();
  const openCharge = useCallback((id: string) => setChargeId(id), []);
  const onChargeDeleted = useMemo(
    () => (): void => {
      setChargeId(null);
      onReportChanged();
    },
    [onReportChanged],
  );

  return (
    <OpenChargeContext.Provider value={openCharge}>
      {children}
      <Sheet open={chargeId != null} onOpenChange={open => !open && setChargeId(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-5xl">
          <SheetHeader>
            <SheetTitle>{t('Charge')}</SheetTitle>
            <SheetDescription>
              {t('Edits here show in the report as soon as they save.')}
            </SheetDescription>
          </SheetHeader>
          {chargeId && (
            <div className="px-4 pb-4">
              <RowExpansion
                key={chargeId}
                chargeId={chargeId}
                expandAll={false}
                batchDetails={undefined}
                onChange={() => refreshCharge(chargeId, true)}
                onChargeDeleted={onChargeDeleted}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </OpenChargeContext.Provider>
  );
}
