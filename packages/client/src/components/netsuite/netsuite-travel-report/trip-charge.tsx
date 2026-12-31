import { useId, useState, type FormEvent, type ReactElement } from 'react';
import { Building2 } from 'lucide-react';
import { NetSuiteSyncState } from '../../../gql/schema-types.js';
import { useChargeTripToCompany } from '../../../hooks/use-netsuite-expenses.js';
import { t } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { Button } from '../../ui/button.js';
import { Checkbox } from '../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';
import { NetSuiteState } from '../netsuite-parts.js';
import type { ReportTrip } from './group-lines.js';

/** A company of the group that can be charged */
export type ChargedCompany = { readonly id: string; readonly name: string };

type Props = {
  trip: ReportTrip;
  /** What the report has of the others who were on the same trip */
  companions: readonly ReportTrip[];
  companies: readonly ChargedCompany[];
  onChanged: () => void;
};

function isExcessLeft({ excess, excessDocument }: ReportTrip): boolean {
  return !!excess && excess.raw > 0 && excessDocument?.syncState !== NetSuiteSyncState.Synced;
}

/** The company of the group that bears what the trip cost, or the button to charge one. */
export function TripCharge(props: Props): ReactElement | null {
  const { trip, companies } = props;
  const [isOpen, setIsOpen] = useState(false);
  const { chargeDocument: document, isChargeOutdated } = trip;
  const isSent = document?.syncState === NetSuiteSyncState.Synced;
  if (!document && companies.length === 0) {
    return null;
  }
  return (
    <>
      {isSent && (
        <p className="flex justify-end gap-2">
          {t('Charged to {company}', { company: document.chargedCompanyName ?? '' })}
          <NetSuiteState document={document} />
        </p>
      )}
      {isChargeOutdated && (
        <p className="text-amber-800">{t('What it cost changed since it was charged.')}</p>
      )}
      {document?.error && <p className="text-red-800">{serverText(document.error)}</p>}
      {companies.length > 0 && (
        <Button variant="outline" size="sm" onClick={() => setIsOpen(true)}>
          <Building2 className="size-4" />
          {document
            ? isSent && !isChargeOutdated
              ? t('Change the company')
              : t('Charge it again')
            : t('Charge another company')}
        </Button>
      )}
      {isOpen && <ChargeDialog {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}

/** Asks which company to charge, and for whom. Mounted is open. */
function ChargeDialog({
  trip,
  companions,
  companies,
  onChanged,
  onClose,
}: Props & { onClose: () => void }): ReactElement {
  const id = useId();
  const { fetching, chargeTripToCompany } = useChargeTripToCompany();
  const { businessTripId, chargeDocument } = trip;
  const before = companies.find(company => company.id === chargeDocument?.chargedCompanyId);
  const [companyId, setCompanyId] = useState(
    before?.id ?? (companies.length === 1 ? companies[0].id : ''),
  );
  const [isForAll, setIsForAll] = useState(companions.length > 0);
  const charged = isForAll ? [trip, ...companions] : [trip];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!businessTripId) {
      return;
    }
    const isDone = await chargeTripToCompany({
      businessTripId,
      subsidiaryId: companyId,
      employeeIds: charged.flatMap(({ travellerId }) => travellerId ?? []),
    });
    if (isDone) {
      onClose();
      onChanged();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-4 text-start">
          <DialogHeader>
            <DialogTitle>{t('Charge the trip to another company')}</DialogTitle>
            <DialogDescription>
              {t(
                'Everything NetSuite has on the trip leaves your books and goes to those of the company, on the same accounts, with one journal entry between the two for each traveller. The company then owes you that amount.',
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-company`}>{t('Company')}</Label>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger id={`${id}-company`} className="w-full">
                <SelectValue placeholder={t('Choose')} />
              </SelectTrigger>
              <SelectContent>
                {companies.map(company => (
                  <SelectItem key={company.id} value={company.id}>
                    <bdi>{company.name}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {companions.length > 0 && (
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${id}-all`}
                className="mt-0.5"
                checked={isForAll}
                onCheckedChange={value => setIsForAll(value === true)}
              />
              <Label htmlFor={`${id}-all`} className="leading-5 font-normal">
                {t('Also what it cost for {names}', {
                  names: companions
                    .map(({ employeeName, name }) => employeeName ?? name)
                    .join(', '),
                })}
              </Label>
            </div>
          )}
          {charged.some(isExcessLeft) && (
            <p className="text-sm text-amber-800">
              {t(
                'The excess expenses are not booked in NetSuite yet. Book them first, so that they go to the company with the rest.',
              )}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={fetching || !companyId}>
              {fetching && <Spinner />}
              {t('Book it in NetSuite')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
