import { useState, type FormEvent, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import {
  Currency,
  HealthFund,
  WorkerEmploymentType,
  WorkerProvider,
} from '../../../gql/schema-types.js';
import { FIAT_CURRENCIES } from '../../../helpers/currency.js';
import { isValidIsraeliId } from '../../../helpers/israeli-id.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  parseOptionalNumber,
  toTimelessDate,
} from '../../../helpers/payroll.js';
import { useUpdateWorker } from '../../../hooks/use-payroll-worker-mutations.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { t, tc } from '../../../i18n/index.js';
import type {
  ProfileTab_worker$data,
  ProfileTab_worker$key,
} from '../../../relay/__generated__/ProfileTab_worker.graphql.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { Textarea } from '../../ui/textarea.js';
import { InvalidNationalId } from '../invalid-national-id.js';
import { PROVIDER_LABELS } from '../workers/create-worker-dialog.js';

const workerFragment = graphql`
  fragment ProfileTab_worker on Worker {
    id
    firstName
    lastName
    employmentType
    nationalId
    birthDate
    gender
    email
    phone
    address
    healthFund
    israelResident
    controllingShareholder
    rndEmployee
    startDate
    endDate
    provider
    deelContractId
    currency
    notes
    bankAccount {
      bankNumber
      branchNumber
      accountNumber
    }
  }
`;

const HEALTH_FUND_LABELS: Record<HealthFund, string> = {
  [HealthFund.Clalit]: t('Clalit'),
  [HealthFund.Maccabi]: t('Maccabi'),
  [HealthFund.Meuhedet]: t('Meuhedet'),
  [HealthFund.Leumit]: t('Leumit'),
  [HealthFund.None]: t('Not a member of a health fund'),
};

type RndEmployeeChoice = 'unset' | 'yes' | 'no';

const RND_EMPLOYEE_OPTIONS: { value: RndEmployeeChoice; label: string }[] = [
  { value: 'unset', label: t('Not stated') },
  { value: 'yes', label: t('Yes: the whole salary is an R&D expense') },
  { value: 'no', label: t('No') },
];

function rndEmployeeChoice(value: boolean | null | undefined): RndEmployeeChoice {
  return value == null ? 'unset' : value ? 'yes' : 'no';
}

type FormState = {
  employmentType: WorkerEmploymentType;
  firstName: string;
  lastName: string;
  nationalId: string;
  birthDate: string;
  gender: string;
  email: string;
  phone: string;
  address: string;
  /** '' is not stated; the server can change a stated fund but not clear it */
  healthFund: HealthFund | '';
  israelResident: boolean;
  controllingShareholder: boolean;
  /** 'unset' is not stated; the server can change a stated flag but not clear it */
  rndEmployee: RndEmployeeChoice;
  startDate: string;
  endDate: string;
  provider: WorkerProvider;
  deelContractId: string;
  currency: string;
  notes: string;
  bankNumber: string;
  branchNumber: string;
  accountNumber: string;
};

function toForm(worker: ProfileTab_worker$data): FormState {
  return {
    employmentType: worker.employmentType,
    firstName: worker.firstName ?? '',
    lastName: worker.lastName ?? '',
    nationalId: worker.nationalId ?? '',
    birthDate: worker.birthDate ?? '',
    gender: worker.gender ?? '',
    email: worker.email ?? '',
    phone: worker.phone ?? '',
    address: worker.address ?? '',
    healthFund: worker.healthFund ?? '',
    israelResident: worker.israelResident ?? true,
    controllingShareholder: worker.controllingShareholder,
    rndEmployee: rndEmployeeChoice(worker.rndEmployee),
    startDate: worker.startDate,
    endDate: worker.endDate ?? '',
    provider: worker.provider,
    deelContractId: worker.deelContractId ?? '',
    currency: worker.currency ?? '',
    notes: worker.notes ?? '',
    bankNumber: worker.bankAccount?.bankNumber?.toString() ?? '',
    branchNumber: worker.bankAccount?.branchNumber?.toString() ?? '',
    accountNumber: worker.bankAccount?.accountNumber?.toString() ?? '',
  };
}

type Props = {
  worker: ProfileTab_worker$key;
  canEdit: boolean;
  /** reads the worker again, after a save */
  onChange: () => Promise<void>;
};

/** Personal and employment details; the owner edits them in place. */
export function ProfileTab({ worker: workerKey, canEdit, onChange }: Props): ReactElement {
  const worker = useFragment(workerFragment, workerKey);
  const [form, setForm] = useState<FormState>(() => toForm(worker));
  // The worker the form was filled from; null when it is to be filled again.
  const [savedFrom, setSavedFrom] = useState<ProfileTab_worker$data | null>(worker);
  if (savedFrom !== worker) {
    // The worker changed (after a save here or elsewhere): start from what the server has.
    setSavedFrom(worker);
    setForm(toForm(worker));
  }
  // Plain strings and booleans: comparing the serialized forms is exact
  useUnsavedChangesGuard(
    canEdit && JSON.stringify(form) !== JSON.stringify(toForm(worker)),
    t("You have unsaved changes in the worker's profile. Discard them and leave?"),
  );
  const { fetching, execute } = useUpdateWorker();
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));
  const isIsraeli = form.employmentType === WorkerEmploymentType.IsraeliEmployee;
  const nationalId = form.nationalId.trim();
  // an ID saved before this check must not block a change of another detail
  const invalidId =
    isIsraeli &&
    !!nationalId &&
    nationalId !== (worker.nationalId ?? '') &&
    !isValidIsraeliId(nationalId);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (invalidId) {
      return;
    }
    const saved = await execute({
      id: worker.id,
      input: {
        employmentType: form.employmentType,
        firstName: form.firstName.trim() || null,
        lastName: form.lastName.trim() || null,
        nationalId: form.nationalId.trim() || null,
        birthDate: toTimelessDate(form.birthDate),
        gender: form.gender.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        healthFund: form.healthFund || null,
        israelResident: form.israelResident,
        controllingShareholder: form.controllingShareholder,
        // sent only when it changed: saving other details must not turn "not stated" into "no"
        ...(form.rndEmployee === rndEmployeeChoice(worker.rndEmployee) ||
        form.rndEmployee === 'unset'
          ? {}
          : { rndEmployee: form.rndEmployee === 'yes' }),
        startDate: toTimelessDate(form.startDate),
        endDate: toTimelessDate(form.endDate),
        provider: form.provider,
        deelContractId: form.deelContractId.trim() || null,
        currency: (form.currency || null) as Currency | null,
        notes: form.notes.trim() || null,
        bankNumber: parseOptionalNumber(form.bankNumber),
        branchNumber: parseOptionalNumber(form.branchNumber),
        accountNumber: parseOptionalNumber(form.accountNumber),
      },
    });
    if (saved) {
      await onChange();
      // Also when the server kept none of what was typed (a space at the end): the worker is then
      // the one the form was filled from.
      setSavedFrom(null);
    }
  };

  const field = (
    key: keyof FormState,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`profile-${key}`}>{label}</Label>
      <Input
        id={`profile-${key}`}
        value={form[key] as string}
        onChange={event => set(key, event.target.value as never)}
        disabled={!canEdit}
        {...props}
      />
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <section className="grid gap-4 md:grid-cols-3">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-3">
          {tc('details', 'Personal')}
        </h3>
        {field('firstName', t('First name'))}
        {field('lastName', t('Last name'))}
        {field('email', t('Email'), { type: 'email' })}
        {field('phone', t('Phone'))}
        {field('address', t('Address'))}
        {isIsraeli && (
          <div className="flex flex-col gap-1.5">
            {field('nationalId', t('National ID'), {
              inputMode: 'numeric',
              'aria-invalid': invalidId,
            })}
            {invalidId && <InvalidNationalId />}
          </div>
        )}
        {isIsraeli && field('birthDate', t('Birth date'), { type: 'date' })}
        {isIsraeli && field('gender', t('Gender'))}
        {isIsraeli && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="profile-health-fund">{t('Health fund')}</Label>
            <Select
              value={form.healthFund}
              onValueChange={value => set('healthFund', value as HealthFund)}
              disabled={!canEdit}
            >
              <SelectTrigger id="profile-health-fund">
                <SelectValue placeholder={t('Not stated')} />
              </SelectTrigger>
              <SelectContent>
                {Object.values(HealthFund).map(fund => (
                  <SelectItem key={fund} value={fund}>
                    {HEALTH_FUND_LABELS[fund]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t('Printed on Form 101. Until it is stated, the form leaves it empty.')}
            </p>
          </div>
        )}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-3">{t('Employment')}</h3>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-kind">{t('Kind')}</Label>
          <Select
            value={form.employmentType}
            onValueChange={value => set('employmentType', value as WorkerEmploymentType)}
            disabled={!canEdit}
          >
            <SelectTrigger id="profile-kind">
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
        {field('startDate', t('Start date'), { type: 'date', required: true })}
        {field('endDate', t('End date'), { type: 'date' })}
        {isIsraeli ? (
          <>
            <div className="flex items-center gap-2">
              <Switch
                id="profile-controlling"
                checked={form.controllingShareholder}
                onCheckedChange={checked => set('controllingShareholder', checked)}
                disabled={!canEdit}
              />
              <Label htmlFor="profile-controlling">
                {t('Controlling shareholder (בעל שליטה)')}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="profile-resident"
                checked={form.israelResident}
                onCheckedChange={checked => set('israelResident', checked)}
                disabled={!canEdit}
              />
              <Label htmlFor="profile-resident">{t('Israel resident')}</Label>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-rnd">{t('R&D employee (form 973)')}</Label>
              <Select
                value={form.rndEmployee}
                onValueChange={value => set('rndEmployee', value as RndEmployeeChoice)}
                disabled={!canEdit}
              >
                <SelectTrigger id="profile-rnd">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RND_EMPLOYEE_OPTIONS.map(option => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      // a stated flag can be changed, not cleared
                      disabled={option.value === 'unset' && worker.rndEmployee != null}
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Counts in row 14 of Part B when the worker's entire salary is booked as R&D expense. When no worker states it and the salary is booked under an R&D sort code, every employee counts.",
                )}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-provider">{t('Paid through')}</Label>
              <Select
                value={form.provider}
                onValueChange={value => set('provider', value as WorkerProvider)}
                disabled={!canEdit}
              >
                <SelectTrigger id="profile-provider">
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
            {field('deelContractId', t('Contract id'))}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-currency">{t('Currency')}</Label>
              <Select
                value={form.currency}
                onValueChange={value => set('currency', value)}
                disabled={!canEdit}
              >
                <SelectTrigger id="profile-currency">
                  <SelectValue placeholder={t('Currency')} />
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
      </section>

      {isIsraeli && (
        <section className="grid gap-4 md:grid-cols-3">
          <h3 className="text-sm font-semibold text-gray-700 md:col-span-3">
            {t('Bank account for salary')}
          </h3>
          {field('bankNumber', t('Bank'), { inputMode: 'numeric' })}
          {field('branchNumber', t('Branch'), { inputMode: 'numeric' })}
          {field('accountNumber', t('Account'), { inputMode: 'numeric' })}
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <Label htmlFor="profile-notes">{t('Notes')}</Label>
        <Textarea
          id="profile-notes"
          value={form.notes}
          onChange={event => set('notes', event.target.value)}
          disabled={!canEdit}
        />
      </section>

      {canEdit && (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setForm(toForm(worker))}>
            {t('Reset')}
          </Button>
          <Button type="submit" disabled={fetching || invalidId}>
            {t('Save profile')}
          </Button>
        </div>
      )}
    </form>
  );
}
