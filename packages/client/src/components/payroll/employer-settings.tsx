import { useState, type FormEvent, type ReactElement } from 'react';
import { Settings } from 'lucide-react';
import { useQuery } from 'urql';
import {
  PayrollEmployerSettingsDocument,
  PayrollEmployerSettingsFieldsFragmentDoc,
  type PayrollEmployerSettingsFieldsFragment,
  type PayrollEmployerSettingsInput,
} from '../../gql/graphql.js';
import { getFragmentData } from '../../gql/index.js';
import { parseOptionalNumber } from '../../helpers/payroll.js';
import { useUpdatePayrollEmployerSettings } from '../../hooks/use-payroll-employer-settings.js';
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
  deductionFileNumber: [/^9\d{8}$/, '9 digits, starting with 9'],
  nationalInsuranceFileNumber: [/^\d{9}$/, '9 digits'],
  masavInstitutionCode: [/^\d{8}$/, '8 digits'],
  masavSenderCode: [/^\d{5}$/, '5 digits'],
  bankNumber: [/^\d{1,3}$/, 'up to 3 digits'],
  branchNumber: [/^\d{1,4}$/, 'up to 4 digits'],
  accountNumber: [/^\d{1,20}$/, 'digits only'],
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
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-2">Registrations</h3>
        {field('deductionFileNumber', 'Deduction file (תיק ניכויים)', { inputMode: 'numeric' })}
        {field('nationalInsuranceFileNumber', 'Bituach Leumi file, if different', {
          inputMode: 'numeric',
        })}
        {field('masavInstitutionCode', 'MASAV institution code', { inputMode: 'numeric' })}
        {field('masavSenderCode', 'MASAV sender code', { inputMode: 'numeric' })}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-2">
          Contact person (pension file)
        </h3>
        {field('contactFirstName', 'First name')}
        {field('contactLastName', 'Last name')}
        {field('contactPhone', 'Phone', { type: 'tel' })}
        {field('contactMobile', 'Mobile', { type: 'tel' })}
        {field('contactEmail', 'Email', { type: 'email' })}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <h3 className="text-sm font-semibold text-gray-700 md:col-span-3">
          Bank account the pension deposits are paid from
        </h3>
        {field('bankNumber', 'Bank', { inputMode: 'numeric' })}
        {field('branchNumber', 'Branch', { inputMode: 'numeric' })}
        {field('accountNumber', 'Account', { inputMode: 'numeric' })}
      </section>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {canEdit ? 'Cancel' : 'Close'}
        </Button>
        {canEdit && (
          <Button type="submit" disabled={fetching || !valid}>
            Save settings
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
          <DialogTitle>Payroll settings</DialogTitle>
          <DialogDescription>
            The employer’s registrations used to generate the month’s files: the pension uniform
            file, the Bituach Leumi report, Form 102 and the MASAV salary transfer.
            {!canEdit && ' Only the business owner can change them.'}
          </DialogDescription>
        </DialogHeader>
        <PayrollErrorAlert error={error} subject="the payroll settings" />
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
        Payroll settings
      </Button>
      {open && <EmployerSettingsDialog open={open} onOpenChange={setOpen} canEdit={canEdit} />}
    </>
  );
}
