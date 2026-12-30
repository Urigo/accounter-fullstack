import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { PayBasis } from '../../../gql/schema-types.js';
import {
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  formatPercent,
  isPayrollMonth,
  parseOptionalNumber,
} from '../../../helpers/payroll.js';
import { useAddEmployeeTerms } from '../../../hooks/use-payroll-worker-mutations.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { ltr, numericDateLocale, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import type {
  TermsTab_worker$data,
  TermsTab_worker$key,
} from '../../../relay/__generated__/TermsTab_worker.graphql.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { Textarea } from '../../ui/textarea.js';
import { PayrollMonthInput } from '../period-pickers.js';
import { Cell, ListEditor } from './list-editor.js';

const workerFragment = graphql`
  fragment TermsTab_worker on Worker {
    id
    termsHistory {
      id
      effectiveFrom
      payBasis
      baseSalary
      jobPercentage
      workDaysPerWeek
      globalOvertimeAmount
      globalOvertimePensionable
      allowances {
        code
        label
        amount
        pensionable
        taxable
      }
      benefits {
        code
        label
        value
      }
      notes
      createdAt
    }
  }
`;

type TermsVersion = TermsTab_worker$data['termsHistory'][number];

const PAY_BASIS_LABELS: Record<PayBasis, string> = {
  [PayBasis.Monthly]: t('Monthly'),
  [PayBasis.Hourly]: t('Hourly'),
  [PayBasis.Daily]: t('Daily'),
  [PayBasis.Project]: t('Project'),
};

/** Common allowance and benefit codes, offered as suggestions. */
const ALLOWANCE_CODES = ['TRAVEL', 'PHONE', 'MEALS', 'CAR_ALLOWANCE', 'CONVALESCENCE', 'OTHER'];
const BENEFIT_CODES = ['CAR', 'PHONE', 'MEALS', 'GIFT', 'OTHER'];

type Allowance = {
  code: string;
  label: string;
  amount: string;
  pensionable: boolean;
  taxable: boolean;
};
type Benefit = { code: string; label: string; value: string };

type FormState = {
  effectiveFrom: string;
  payBasis: PayBasis;
  baseSalary: string;
  jobPercentage: string;
  workDaysPerWeek: string;
  globalOvertimeAmount: string;
  globalOvertimePensionable: boolean;
  allowances: Allowance[];
  benefits: Benefit[];
  notes: string;
};

function fromVersion(version: TermsVersion | undefined): FormState {
  return {
    effectiveFrom: defaultPayrollMonth(),
    payBasis: version?.payBasis ?? PayBasis.Monthly,
    baseSalary: version ? String(version.baseSalary) : '',
    jobPercentage: version ? String(version.jobPercentage) : '100',
    workDaysPerWeek: version ? String(version.workDaysPerWeek) : '5',
    globalOvertimeAmount:
      version?.globalOvertimeAmount == null ? '' : String(version.globalOvertimeAmount),
    globalOvertimePensionable: version?.globalOvertimePensionable ?? false,
    allowances:
      version?.allowances.map(allowance => ({
        code: allowance.code,
        label: allowance.label ?? '',
        amount: String(allowance.amount),
        pensionable: allowance.pensionable,
        taxable: allowance.taxable,
      })) ?? [],
    benefits:
      version?.benefits.map(benefit => ({
        code: benefit.code,
        label: benefit.label ?? '',
        value: String(benefit.value),
      })) ?? [],
    notes: '',
  };
}

type Props = {
  worker: TermsTab_worker$key;
  canEdit: boolean;
  onChange: () => void;
};

/** Effective-dated employment terms: the newest version from its month on wins. */
export function TermsTab({ worker, canEdit, onChange }: Props): ReactElement {
  const { id: workerId, termsHistory: history } = useFragment(workerFragment, worker);
  const versions = useMemo(
    () => history.toSorted((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom)),
    [history],
  );
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">
          {t(
            'Each version applies from its month until the next one. Past months keep the terms they had, so they can be recalculated exactly.',
          )}
        </p>
        {canEdit && !adding && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            {t('New version')}
          </Button>
        )}
      </div>

      {adding && (
        <TermsForm
          workerId={workerId}
          base={versions[0]}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChange();
          }}
        />
      )}

      {versions.length === 0 ? (
        <p className="text-gray-500">{t('No employment terms yet.')}</p>
      ) : (
        <ol className="relative flex flex-col gap-4 border-s-2 border-gray-200 ps-6">
          {versions.map((version, index) => (
            <li key={version.id} className="relative" data-testid="terms-version">
              <span
                className={cn(
                  'absolute top-5 -start-[31px] size-3 rounded-full border-2 border-white',
                  index === 0 ? 'bg-gray-900' : 'bg-gray-300',
                )}
              />
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    {t('From {month}', { month: formatMonth(version.effectiveFrom) })}
                    {index === 0 && <Badge variant="secondary">{t('Current')}</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 md:grid-cols-5">
                    <Term label={t('Base salary')}>
                      <bdi dir="ltr">{formatIls(version.baseSalary)}</bdi>{' '}
                      <span className="text-gray-500">
                        {PAY_BASIS_LABELS[version.payBasis].toLowerCase()}
                      </span>
                    </Term>
                    <Term label={t('Job')}>{formatPercent(version.jobPercentage)}</Term>
                    <Term label={t('Work days')}>
                      {t('{count} a week', { count: version.workDaysPerWeek })}
                    </Term>
                    <Term label={t('Global overtime')}>
                      {version.globalOvertimeAmount == null
                        ? '—'
                        : `${ltr(formatIls(version.globalOvertimeAmount))}${version.globalOvertimePensionable ? ` (${t('pensionable')})` : ''}`}
                    </Term>
                    <Term label={t('Recorded')}>
                      {new Date(version.createdAt).toLocaleDateString(numericDateLocale)}
                    </Term>
                  </div>
                  {version.allowances.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <span className="text-gray-500">{t('Allowances:')}</span>
                      {version.allowances.map(allowance => (
                        <Badge key={allowance.code} variant="outline">
                          {allowance.label || allowance.code}{' '}
                          <bdi dir="ltr">{formatIls(allowance.amount, 0)}</bdi>
                          {allowance.pensionable ? ` · ${t('pensionable')}` : ''}
                          {allowance.taxable ? '' : ` · ${t('tax-free')}`}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {version.benefits.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <span className="text-gray-500">{t('Benefits in kind:')}</span>
                      {version.benefits.map(benefit => (
                        <Badge key={benefit.code} variant="outline">
                          {benefit.label || benefit.code}{' '}
                          <bdi dir="ltr">{formatIls(benefit.value, 0)}</bdi>
                        </Badge>
                      ))}
                    </div>
                  )}
                  {version.notes && <p className="text-gray-600">{version.notes}</p>}
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Term({ label, children }: { label: string; children: React.ReactNode }): ReactElement {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="tabular-nums">{children}</span>
    </div>
  );
}

function TermsForm({
  workerId,
  base,
  onCancel,
  onSaved,
}: {
  workerId: string;
  base: TermsVersion | undefined;
  onCancel: () => void;
  onSaved: () => void;
}): ReactElement {
  const [form, setForm] = useState<FormState>(() => fromVersion(base));
  // Plain data, compared with what the form opened with: comparing the serialized forms is exact
  useUnsavedChangesGuard(
    JSON.stringify(form) !== JSON.stringify(fromVersion(base)),
    t('You have an unsaved new terms version. Discard it and leave?'),
  );
  const { fetching, execute } = useAddEmployeeTerms();
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));
  const baseSalary = parseOptionalNumber(form.baseSalary);
  const valid = isPayrollMonth(form.effectiveFrom) && baseSalary != null;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const saved = await execute({
      workerId,
      input: {
        effectiveFrom: form.effectiveFrom,
        payBasis: form.payBasis,
        baseSalary,
        jobPercentage: parseOptionalNumber(form.jobPercentage),
        workDaysPerWeek: parseOptionalNumber(form.workDaysPerWeek),
        globalOvertimeAmount: parseOptionalNumber(form.globalOvertimeAmount),
        globalOvertimePensionable: form.globalOvertimePensionable,
        allowances: form.allowances
          .filter(allowance => allowance.code && parseOptionalNumber(allowance.amount) != null)
          .map(allowance => ({
            code: allowance.code,
            label: allowance.label || null,
            amount: parseOptionalNumber(allowance.amount) ?? 0,
            pensionable: allowance.pensionable,
            taxable: allowance.taxable,
          })),
        benefits: form.benefits
          .filter(benefit => benefit.code && parseOptionalNumber(benefit.value) != null)
          .map(benefit => ({
            code: benefit.code,
            label: benefit.label || null,
            value: parseOptionalNumber(benefit.value) ?? 0,
          })),
        notes: form.notes.trim() || null,
      },
    });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('New version of the terms')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-from">{t('Effective from')}</Label>
              <PayrollMonthInput
                id="terms-from"
                className="w-full"
                month={isPayrollMonth(form.effectiveFrom) ? form.effectiveFrom : null}
                onChange={month => set('effectiveFrom', month)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-basis">{t('Pay basis')}</Label>
              <Select
                value={form.payBasis}
                onValueChange={value => set('payBasis', value as PayBasis)}
              >
                <SelectTrigger id="terms-basis">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(PayBasis).map(basis => (
                    <SelectItem key={basis} value={basis}>
                      {PAY_BASIS_LABELS[basis]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-base">{t('Base salary (₪)')}</Label>
              <Input
                id="terms-base"
                type="number"
                step="0.01"
                value={form.baseSalary}
                onChange={event => set('baseSalary', event.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-job">{t('Job %')}</Label>
              <Input
                id="terms-job"
                type="number"
                step="0.01"
                value={form.jobPercentage}
                onChange={event => set('jobPercentage', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-days">{t('Work days a week')}</Label>
              <Input
                id="terms-days"
                type="number"
                value={form.workDaysPerWeek}
                onChange={event => set('workDaysPerWeek', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="terms-overtime">{t('Global overtime (₪)')}</Label>
              <Input
                id="terms-overtime"
                type="number"
                step="0.01"
                value={form.globalOvertimeAmount}
                onChange={event => set('globalOvertimeAmount', event.target.value)}
              />
            </div>
            <div className="flex items-center gap-2 self-end pb-2">
              <Switch
                id="terms-overtime-pensionable"
                checked={form.globalOvertimePensionable}
                onCheckedChange={checked => set('globalOvertimePensionable', checked)}
              />
              <Label htmlFor="terms-overtime-pensionable">{t('Overtime is pensionable')}</Label>
            </div>
          </div>

          <ListEditor
            label={t('Allowances')}
            items={form.allowances}
            onChange={items => set('allowances', items)}
            create={() => ({ code: '', label: '', amount: '', pensionable: false, taxable: true })}
            renderItem={(item, update) => (
              <>
                <Cell label={t('Code')}>
                  <Input
                    list="allowance-codes"
                    className="w-40"
                    value={item.code}
                    onChange={event => update({ code: event.target.value.toUpperCase() })}
                  />
                </Cell>
                <Cell label={t('Label')}>
                  <Input
                    value={item.label}
                    onChange={event => update({ label: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Amount (₪)')}>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-32"
                    value={item.amount}
                    onChange={event => update({ amount: event.target.value })}
                  />
                </Cell>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={item.pensionable}
                    onCheckedChange={checked => update({ pensionable: checked === true })}
                  />
                  {t('Pensionable')}
                </Label>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={item.taxable}
                    onCheckedChange={checked => update({ taxable: checked === true })}
                  />
                  {t('Taxable')}
                </Label>
              </>
            )}
          />
          <datalist id="allowance-codes">
            {ALLOWANCE_CODES.map(code => (
              <option key={code} value={code} />
            ))}
          </datalist>

          <ListEditor
            label={t('Benefits in kind (taxable value, זקיפת שווי)')}
            items={form.benefits}
            onChange={items => set('benefits', items)}
            create={() => ({ code: '', label: '', value: '' })}
            renderItem={(item, update) => (
              <>
                <Cell label={t('Code')}>
                  <Input
                    list="benefit-codes"
                    className="w-40"
                    value={item.code}
                    onChange={event => update({ code: event.target.value.toUpperCase() })}
                  />
                </Cell>
                <Cell label={t('Label')}>
                  <Input
                    value={item.label}
                    onChange={event => update({ label: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Value (₪)')}>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-32"
                    value={item.value}
                    onChange={event => update({ value: event.target.value })}
                  />
                </Cell>
              </>
            )}
          />
          <datalist id="benefit-codes">
            {BENEFIT_CODES.map(code => (
              <option key={code} value={code} />
            ))}
          </datalist>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="terms-notes">{t('Notes')}</Label>
            <Textarea
              id="terms-notes"
              value={form.notes}
              onChange={event => set('notes', event.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!valid || fetching}>
              {t('Save version')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
