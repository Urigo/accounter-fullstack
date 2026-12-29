import { useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Currency, WorkerEmploymentType, WorkerProvider } from '../../../gql/schema-types.js';
import { FIAT_CURRENCIES } from '../../../helpers/currency.js';
import { isValidIsraeliId } from '../../../helpers/israeli-id.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  toTimelessDate,
} from '../../../helpers/payroll.js';
import { useCreateWorker } from '../../../hooks/use-payroll-worker-mutations.js';
import { t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { InvalidNationalId } from '../invalid-national-id.js';

export const PROVIDER_LABELS: Record<WorkerProvider, string> = {
  [WorkerProvider.Deel]: 'Deel',
  [WorkerProvider.Other]: t('Other provider'),
  [WorkerProvider.None]: t('None (paid directly)'),
};

type FormState = {
  employmentType: WorkerEmploymentType;
  firstName: string;
  lastName: string;
  nationalId: string;
  birthDate: string;
  email: string;
  phone: string;
  startDate: string;
  provider: WorkerProvider;
  deelContractId: string;
  currency: Currency;
  controllingShareholder: boolean;
};

const initialState = (employmentType: WorkerEmploymentType): FormState => ({
  employmentType,
  firstName: '',
  lastName: '',
  nationalId: '',
  birthDate: '',
  email: '',
  phone: '',
  startDate: '',
  provider:
    employmentType === WorkerEmploymentType.ForeignEmployeeProvider
      ? WorkerProvider.Deel
      : WorkerProvider.None,
  deelContractId: '',
  currency: employmentType === WorkerEmploymentType.IsraeliEmployee ? Currency.Ils : Currency.Usd,
  controllingShareholder: false,
});

type Props = {
  /** the kind the list is showing, to start the form with */
  defaultType?: WorkerEmploymentType;
  onCreated?: () => void;
};

/** Adds a worker of any kind; opens the new worker's page once saved. */
export function CreateWorkerDialog({
  defaultType = WorkerEmploymentType.IsraeliEmployee,
  onCreated,
}: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => initialState(defaultType));
  const { fetching, createWorker } = useCreateWorker();
  const navigate = useNavigate();

  const isIsraeli = form.employmentType === WorkerEmploymentType.IsraeliEmployee;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));

  const name = `${form.firstName.trim()} ${form.lastName.trim()}`.trim();
  const nationalId = form.nationalId.trim();
  const invalidId = isIsraeli && !!nationalId && !isValidIsraeliId(nationalId);
  const canSave = !!name && !!form.startDate && !invalidId && !fetching;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    const id = await createWorker({
      input: {
        name,
        employmentType: form.employmentType,
        firstName: form.firstName.trim() || null,
        lastName: form.lastName.trim() || null,
        nationalId: form.nationalId.trim() || null,
        birthDate: toTimelessDate(form.birthDate),
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        startDate: toTimelessDate(form.startDate)!,
        controllingShareholder: isIsraeli ? form.controllingShareholder : null,
        israelResident: isIsraeli ? true : null,
        provider: isIsraeli ? WorkerProvider.None : form.provider,
        deelContractId: form.deelContractId.trim() || null,
        currency: form.currency,
      },
    });
    if (id) {
      setOpen(false);
      setForm(initialState(defaultType));
      onCreated?.();
      navigate(ROUTES.WORKERS.DETAIL(id));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (next) {
          setForm(initialState(defaultType));
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" />
          {t('Add worker')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Add worker')}</DialogTitle>
            <DialogDescription>
              {t(
                'Anyone the business pays. Employment terms, funds and the tax profile are added on the worker’s page.',
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="worker-kind">{t('Kind')}</Label>
              <Select
                value={form.employmentType}
                onValueChange={value => {
                  const type = value as WorkerEmploymentType;
                  setForm(previous => ({
                    ...initialState(type),
                    firstName: previous.firstName,
                    lastName: previous.lastName,
                    email: previous.email,
                    phone: previous.phone,
                    startDate: previous.startDate,
                  }));
                }}
              >
                <SelectTrigger id="worker-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EMPLOYMENT_TYPES.map(type => (
                    <SelectItem key={type} value={type}>
                      {EMPLOYMENT_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-first-name">{t('First name')}</Label>
              <Input
                id="worker-first-name"
                value={form.firstName}
                onChange={event => set('firstName', event.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-last-name">{t('Last name')}</Label>
              <Input
                id="worker-last-name"
                value={form.lastName}
                onChange={event => set('lastName', event.target.value)}
              />
            </div>
            {isIsraeli && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="worker-national-id">{t('National ID')}</Label>
                  <Input
                    id="worker-national-id"
                    inputMode="numeric"
                    value={form.nationalId}
                    onChange={event => set('nationalId', event.target.value)}
                    aria-invalid={invalidId}
                  />
                  {invalidId && <InvalidNationalId />}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="worker-birth-date">{t('Birth date')}</Label>
                  <Input
                    id="worker-birth-date"
                    type="date"
                    value={form.birthDate}
                    onChange={event => set('birthDate', event.target.value)}
                  />
                </div>
              </>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-email">{t('Email')}</Label>
              <Input
                id="worker-email"
                type="email"
                value={form.email}
                onChange={event => set('email', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-phone">{t('Phone')}</Label>
              <Input
                id="worker-phone"
                value={form.phone}
                onChange={event => set('phone', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="worker-start-date">{t('Start date')}</Label>
              <Input
                id="worker-start-date"
                type="date"
                value={form.startDate}
                onChange={event => set('startDate', event.target.value)}
                required
              />
            </div>
            {isIsraeli ? (
              <div className="flex items-center gap-2 self-end pb-2">
                <Switch
                  id="worker-controlling"
                  checked={form.controllingShareholder}
                  onCheckedChange={checked => set('controllingShareholder', checked)}
                />
                <Label htmlFor="worker-controlling">{t('Controlling shareholder')}</Label>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="worker-provider">{t('Paid through')}</Label>
                  <Select
                    value={form.provider}
                    onValueChange={value => set('provider', value as WorkerProvider)}
                  >
                    <SelectTrigger id="worker-provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(WorkerProvider).map(provider => (
                        <SelectItem key={provider} value={provider}>
                          {PROVIDER_LABELS[provider]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="worker-contract">{t('Contract id')}</Label>
                  <Input
                    id="worker-contract"
                    value={form.deelContractId}
                    onChange={event => set('deelContractId', event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="worker-currency">{t('Currency')}</Label>
                  <Select
                    value={form.currency}
                    onValueChange={value => set('currency', value as Currency)}
                  >
                    <SelectTrigger id="worker-currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIAT_CURRENCIES.map(currency => (
                        <SelectItem key={currency} value={currency}>
                          {currency}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {t('Add worker')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
