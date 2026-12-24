import { useState, type FormEvent, type ReactElement } from 'react';
import { Settings } from 'lucide-react';
import { useQuery } from 'urql';
import {
  PayrollEmployerSettingsDocument,
  PayrollEmployerSettingsFieldsFragmentDoc,
  type PayrollEmployerSettingsFieldsFragment,
} from '../../gql/graphql.js';
import { getFragmentData } from '../../gql/index.js';
import type { PayrollEmployerSettingsInput } from '../../gql/schema-types.js';
import { parseOptionalNumber } from '../../helpers/payroll.js';
import { useUpdatePayrollEmployerSettings } from '../../hooks/use-payroll-employer-settings.js';
import { t } from '../../i18n/index.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { PayrollErrorAlert } from './payroll-error.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment PayrollEmployerSettingsFields on PayrollEmployerSettings {
    id
    deductionFileNumber
    nationalInsuranceFileNumber
    masavInstitutionCode
    masavSenderCode
    contactFirstName
    contactLastName
    contactPhone
    contactMobile
    contactEmail
    bankNumber
    branchNumber
    accountNumber
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollEmployerSettings {
    payrollEmployerSettings {
      id
      ...PayrollEmployerSettingsFields
    }
  }
`;

type FormState = Record<keyof PayrollEmployerSettingsInput, string>;

const FIELDS: (keyof PayrollEmployerSettingsInput)[] = [
  'deductionFileNumber',
  'nationalInsuranceFileNumber',
  'masavInstitutionCode',
  'masavSenderCode',
  'contactFirstName',
  'contactLastName',
  'contactPhone',
  'contactMobile',
  'contactEmail',
  'bankNumber',
  'branchNumber',
  'accountNumber',
];

function toForm(settings: PayrollEmployerSettingsFieldsFragment | null): FormState {
  const form = {} as FormState;
  for (const key of FIELDS) {
    const value = settings?.[key];
    form[key] = value == null ? '' : String(value);
  }
  return form;
}

/** The formats the server stores, so a wrong value is caught before it is sent. */
const FORMATS: Partial<Record<keyof PayrollEmployerSettingsInput, [RegExp, string]>> = {
  deductionFileNumber: [/^9\d{8}$/, t('9 digits, starting with 9')],
  nationalInsuranceFileNumber: [/^\d{9}$/, t('9 digits')],
  masavInstitutionCode: [/^\d{8}$/, t('8 digits')],
  masavSenderCode: [/^\d{5}$/, t('5 digits')],
  bankNumber: [/^\d{1,3}$/, t('up to 3 digits')],
  branchNumber: [/^\d{1,4}$/, t('up to 4 digits')],
  accountNumber: [/^\d{1,20}$/, t('digits only')],
};

/** What is wrong with each field of the form; empty when it can be saved. */
export function validateEmployerSettings(
  form: FormState,
): Partial<Record<keyof PayrollEmployerSettingsInput, string>> {
  const errors: Partial<Record<keyof PayrollEmployerSettingsInput, string>> = {};
  for (const [key, rule] of Object.entries(FORMATS) as [
    keyof PayrollEmployerSettingsInput,
    [RegExp, string],
  ][]) {
    const value = form[key].trim();
    if (value !== '' && !rule[0].test(value)) {
      errors[key] = rule[1];
    }
  }
  return errors;
}

function toInput(form: FormState): PayrollEmployerSettingsInput {
  const text = (key: keyof PayrollEmployerSettingsInput): string | null => form[key].trim() || null;
  return {
    deductionFileNumber: text('deductionFileNumber'),
    nationalInsuranceFileNumber: text('nationalInsuranceFileNumber'),
    masavInstitutionCode: text('masavInstitutionCode'),
    masavSenderCode: text('masavSenderCode'),
    contactFirstName: text('contactFirstName'),
    contactLastName: text('contactLastName'),
    contactPhone: text('contactPhone'),
    contactMobile: text('contactMobile'),
    contactEmail: text('contactEmail'),
    bankNumber: parseOptionalNumber(form.bankNumber),
    branchNumber: parseOptionalNumber(form.branchNumber),
    accountNumber: text('accountNumber'),
  };
}

type FormProps = {
  settings: PayrollEmployerSettingsFieldsFragment | null;
  canEdit: boolean;
  onCancel: () => void;
  onSaved: () => void;
};

export function EmployerSettingsForm({
  settings,
  canEdit,
  onCancel,
  onSaved,
}: FormProps): ReactElement {
  const [form, setForm] = useState<FormState>(() => toForm(settings));
  const { fetching, execute } = useUpdatePayrollEmployerSettings();
  const errors = validateEmployerSettings(form);
  const valid = Object.keys(errors).length === 0;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!canEdit || !valid) {
      return;
    }
    if (await execute({ input: toInput(form) })) {
      onSaved();
    }
  };

  const field = (
    key: keyof PayrollEmployerSettingsInput,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`employer-${key}`}>{label}</Label>
      <Input
        id={`employer-${key}`}
        name={key}
        value={form[key]}
        onChange={event => {
          const { value } = event.target;
          setForm(previous => ({ ...previous, [key]: value }));
        }}
        disabled={!canEdit}
        aria-invalid={errors[key] ? true : undefined}
        {...props}
      />
      {errors[key] && <span className="text-xs text-red-700">{errors[key]}</span>}
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" data-testid="employer-settings-form">
      <section className="grid gap-4 md:grid-cols-2">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-2">{t('Registrations')}</h3>
        {field('deductionFileNumber', t('Deduction file (תיק ניכויים)'), { inputMode: 'numeric' })}
        {field('nationalInsuranceFileNumber', t('Bituach Leumi file, if different'), {
          inputMode: 'numeric',
        })}
        {field('masavInstitutionCode', t('MASAV institution code'), { inputMode: 'numeric' })}
        {field('masavSenderCode', t('MASAV sender code'), { inputMode: 'numeric' })}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-2">
          {t('Contact person (pension file)')}
        </h3>
        {field('contactFirstName', t('First name'))}
        {field('contactLastName', t('Last name'))}
        {field('contactPhone', t('Phone'), { type: 'tel' })}
        {field('contactMobile', t('Mobile'), { type: 'tel' })}
        {field('contactEmail', t('Email'), { type: 'email' })}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-3">
          {t('Bank account the pension deposits are paid from')}
        </h3>
        {field('bankNumber', t('Bank'), { inputMode: 'numeric' })}
        {field('branchNumber', t('Branch'), { inputMode: 'numeric' })}
        {field('accountNumber', t('Account'), { inputMode: 'numeric' })}
      </section>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {canEdit ? t('Cancel') : t('Close')}
        </Button>
        {canEdit && (
          <Button type="submit" disabled={fetching || !valid}>
            {t('Save settings')}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** the owner edits; the accountant only reads */
  canEdit: boolean;
};

/** The employer's payroll registrations, which the run files (pension, MASAV, Form 102) need. */
export function EmployerSettingsDialog({ open, onOpenChange, canEdit }: DialogProps): ReactElement {
  const [{ data, fetching, error }, refetch] = useQuery({
    query: PayrollEmployerSettingsDocument,
    pause: !open,
    requestPolicy: 'network-only',
  });
  const settings = data?.payrollEmployerSettings
    ? getFragmentData(PayrollEmployerSettingsFieldsFragmentDoc, data.payrollEmployerSettings)
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('Payroll settings')}</DialogTitle>
          <DialogDescription>
            {t(
              'The employer’s registrations used to generate the month’s files: the pension uniform file, the Bituach Leumi report, Form 102 and the MASAV salary transfer.',
            )}
            {!canEdit && ` ${t('Only the business owner can change them.')}`}
          </DialogDescription>
        </DialogHeader>
        <PayrollErrorAlert error={error} subject={t('the payroll settings')} />
        {fetching && !data ? (
          <div className="flex justify-center p-6">
            <AccounterBarSpinner />
          </div>
        ) : error ? null : (
          <EmployerSettingsForm
            // A fresh read starts the form from what the server holds.
            key={settings?.id ?? 'none'}
            settings={settings}
            canEdit={canEdit}
            onCancel={() => onOpenChange(false)}
            onSaved={() => {
              refetch({ requestPolicy: 'network-only' });
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Opens the payroll settings: editable for the owner, read-only for the accountant. */
export function EmployerSettingsButton({ canEdit }: { canEdit: boolean }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Settings className="size-4" />
        {t('Payroll settings')}
      </Button>
      {open && <EmployerSettingsDialog open={open} onOpenChange={setOpen} canEdit={canEdit} />}
    </>
  );
}
