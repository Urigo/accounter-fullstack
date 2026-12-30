import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { PayrollFundKind } from '../../../gql/schema-types.js';
import {
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  formatPercent,
  isPayrollMonth,
  parseOptionalNumber,
  toTimelessDate,
} from '../../../helpers/payroll.js';
import { useGetFunds } from '../../../hooks/use-get-funds.js';
import { useAddEmployeeFundAccount } from '../../../hooks/use-payroll-worker-mutations.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { ltr, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import type {
  FundsTab_worker$data,
  FundsTab_worker$key,
} from '../../../relay/__generated__/FundsTab_worker.graphql.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { PayrollMonthInput } from '../period-pickers.js';

const workerFragment = graphql`
  fragment FundsTab_worker on Worker {
    id
    fundAccountsHistory {
      id
      kind
      fundId
      fundName
      effectiveFrom
      active
      policyNumber
      memberId
      fundStartDate
      employeeRate
      employerRate
      severanceRate
      disabilityRate
      section14
      section14Coverage
      section14From
      salaryCap
    }
  }
`;

type FundAccountVersion = FundsTab_worker$data['fundAccountsHistory'][number];

const KIND_LABELS: Record<PayrollFundKind, string> = {
  [PayrollFundKind.Pension]: t('Pension'),
  [PayrollFundKind.TrainingFund]: t('Training fund'),
};

/** Section 14 of one version: whether it applies, since when, and how much of the severance. */
function section14Text(version: FundAccountVersion): string {
  if (!version.section14) {
    return t('No');
  }
  const applies = version.section14From
    ? t('Yes, from {date}', { date: ltr(version.section14From) })
    : t('Yes');
  return version.section14Coverage == null
    ? applies
    : `${applies} (${formatPercent(version.section14Coverage)})`;
}

type Props = {
  worker: FundsTab_worker$key;
  canEdit: boolean;
  onChange: () => void;
};

/** Pension and training fund accounts, with the history of their rates. */
export function FundsTab({ worker, canEdit, onChange }: Props): ReactElement {
  const { id: workerId, fundAccountsHistory: history } = useFragment(workerFragment, worker);
  const [addingKind, setAddingKind] = useState<PayrollFundKind | null>(null);
  const byKind = useMemo(() => {
    const sorted = history.toSorted((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    return [PayrollFundKind.Pension, PayrollFundKind.TrainingFund].map(kind => ({
      kind,
      versions: sorted.filter(version => version.kind === kind),
    }));
  }, [history]);

  return (
    <div className="flex flex-col gap-6">
      {addingKind && (
        <FundForm
          workerId={workerId}
          kind={addingKind}
          base={byKind.find(group => group.kind === addingKind)?.versions[0]}
          onCancel={() => setAddingKind(null)}
          onSaved={() => {
            setAddingKind(null);
            onChange();
          }}
        />
      )}
      {byKind.map(({ kind, versions }) => (
        <section key={kind} className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{KIND_LABELS[kind]}</h3>
            {canEdit && !addingKind && (
              <Button variant="outline" size="sm" onClick={() => setAddingKind(kind)}>
                <Plus className="size-4" />
                {kind === PayrollFundKind.Pension
                  ? t('New pension version')
                  : t('New training fund version')}
              </Button>
            )}
          </div>
          {versions.length === 0 ? (
            <p className="text-sm text-amber-700">
              {kind === PayrollFundKind.Pension
                ? t('No pension account. Deposits cannot be reported without one.')
                : t('No training fund account. Deposits cannot be reported without one.')}
            </p>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('From')}</TableHead>
                    <TableHead>{t('Fund')}</TableHead>
                    <TableHead>{t('Policy / member')}</TableHead>
                    <TableHead className="text-end rtl:text-start">{t('Employee')}</TableHead>
                    <TableHead className="text-end rtl:text-start">{t('Employer')}</TableHead>
                    {kind === PayrollFundKind.Pension && (
                      <>
                        <TableHead className="text-end rtl:text-start">{t('Severance')}</TableHead>
                        <TableHead className="text-end rtl:text-start">{t('Disability')}</TableHead>
                        <TableHead>{t('Section 14')}</TableHead>
                      </>
                    )}
                    <TableHead className="text-end rtl:text-start">{t('Salary cap')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {versions.map((version, index) => (
                    <TableRow
                      key={version.id}
                      className={cn(index > 0 && 'text-gray-500')}
                      data-testid="fund-version"
                    >
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {formatMonth(version.effectiveFrom)}
                          {index === 0 && version.active && (
                            <Badge variant="secondary">{t('Current')}</Badge>
                          )}
                          {!version.active && <Badge variant="outline">{t('Closed')}</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>{version.fundName ?? '—'}</TableCell>
                      <TableCell className="text-xs">
                        {version.policyNumber ?? '—'}
                        {version.memberId ? ` / ${version.memberId}` : ''}
                      </TableCell>
                      <TableCell className="text-end rtl:text-start tabular-nums">
                        {formatPercent(version.employeeRate)}
                      </TableCell>
                      <TableCell className="text-end rtl:text-start tabular-nums">
                        {formatPercent(version.employerRate)}
                      </TableCell>
                      {kind === PayrollFundKind.Pension && (
                        <>
                          <TableCell className="text-end rtl:text-start tabular-nums">
                            {formatPercent(version.severanceRate)}
                          </TableCell>
                          <TableCell className="text-end rtl:text-start tabular-nums">
                            {formatPercent(version.disabilityRate)}
                          </TableCell>
                          <TableCell>{section14Text(version)}</TableCell>
                        </>
                      )}
                      <TableCell className="text-end rtl:text-start tabular-nums">
                        <bdi dir="ltr">
                          {version.salaryCap == null ? '—' : formatIls(version.salaryCap, 0)}
                        </bdi>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

type FormState = {
  fundId: string;
  effectiveFrom: string;
  active: boolean;
  policyNumber: string;
  memberId: string;
  fundStartDate: string;
  employeeRate: string;
  employerRate: string;
  severanceRate: string;
  disabilityRate: string;
  section14: boolean;
  section14Coverage: string;
  section14From: string;
  salaryCap: string;
};

/** Statutory minimum rates for a new pension account (extension order); edited as needed. */
const PENSION_DEFAULTS = { employeeRate: '6', employerRate: '6.5', severanceRate: '6' };
const TRAINING_FUND_DEFAULTS = { employeeRate: '2.5', employerRate: '7.5', severanceRate: '0' };

function fromVersion(kind: PayrollFundKind, version: FundAccountVersion | undefined): FormState {
  const defaults = kind === PayrollFundKind.Pension ? PENSION_DEFAULTS : TRAINING_FUND_DEFAULTS;
  return {
    fundId: version?.fundId ?? '',
    effectiveFrom: defaultPayrollMonth(),
    active: true,
    policyNumber: version?.policyNumber ?? '',
    memberId: version?.memberId ?? '',
    fundStartDate: version?.fundStartDate ?? '',
    employeeRate: version ? String(version.employeeRate) : defaults.employeeRate,
    employerRate: version ? String(version.employerRate) : defaults.employerRate,
    severanceRate: version ? String(version.severanceRate) : defaults.severanceRate,
    disabilityRate: version ? String(version.disabilityRate) : '0',
    section14: version?.section14 ?? kind === PayrollFundKind.Pension,
    section14Coverage: version?.section14Coverage == null ? '' : String(version.section14Coverage),
    section14From: version?.section14From ?? '',
    salaryCap: version?.salaryCap == null ? '' : String(version.salaryCap),
  };
}

function FundForm({
  workerId,
  kind,
  base,
  onCancel,
  onSaved,
}: {
  workerId: string;
  kind: PayrollFundKind;
  base: FundAccountVersion | undefined;
  onCancel: () => void;
  onSaved: () => void;
}): ReactElement {
  const { pensionFunds, trainingFunds } = useGetFunds();
  const funds = kind === PayrollFundKind.Pension ? pensionFunds : trainingFunds;
  const [form, setForm] = useState<FormState>(() => fromVersion(kind, base));
  // Plain data, compared with what the form opened with: comparing the serialized forms is exact
  useUnsavedChangesGuard(
    JSON.stringify(form) !== JSON.stringify(fromVersion(kind, base)),
    t('You have an unsaved new fund account version. Discard it and leave?'),
  );
  const { fetching, execute } = useAddEmployeeFundAccount();
  const section14 = kind === PayrollFundKind.Pension && form.section14;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));
  const employeeRate = parseOptionalNumber(form.employeeRate);
  const employerRate = parseOptionalNumber(form.employerRate);
  const valid = isPayrollMonth(form.effectiveFrom) && employeeRate != null && employerRate != null;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const saved = await execute({
      workerId,
      input: {
        kind,
        fundId: form.fundId || null,
        effectiveFrom: form.effectiveFrom,
        active: form.active,
        policyNumber: form.policyNumber.trim() || null,
        memberId: form.memberId.trim() || null,
        fundStartDate: toTimelessDate(form.fundStartDate),
        employeeRate,
        employerRate,
        severanceRate: parseOptionalNumber(form.severanceRate),
        disabilityRate: parseOptionalNumber(form.disabilityRate),
        section14,
        section14Coverage: parseOptionalNumber(form.section14Coverage),
        // A date left in the hidden field when section 14 was switched off does not count
        section14From: section14 ? toTimelessDate(form.section14From) : null,
        salaryCap: parseOptionalNumber(form.salaryCap),
      },
    });
    if (saved) {
      onSaved();
    }
  };

  const numberField = (key: keyof FormState, label: string): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`fund-${key}`}>{label}</Label>
      <Input
        id={`fund-${key}`}
        type="number"
        step="0.01"
        value={form[key] as string}
        onChange={event => set(key, event.target.value as never)}
      />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {kind === PayrollFundKind.Pension
            ? t('New pension version')
            : t('New training fund version')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="fund-id">{t('Fund')}</Label>
              <Select value={form.fundId} onValueChange={value => set('fundId', value)}>
                <SelectTrigger id="fund-id">
                  <SelectValue placeholder={t('Choose the fund')} />
                </SelectTrigger>
                <SelectContent>
                  {funds.map(fund => (
                    <SelectItem key={fund.id} value={fund.id}>
                      {fund.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-from">{t('Effective from')}</Label>
              <PayrollMonthInput
                id="fund-from"
                className="w-full"
                month={isPayrollMonth(form.effectiveFrom) ? form.effectiveFrom : null}
                onChange={month => set('effectiveFrom', month)}
              />
            </div>
            <div className="flex items-center gap-2 self-end pb-2">
              <Switch
                id="fund-active"
                checked={form.active}
                onCheckedChange={checked => set('active', checked)}
              />
              <Label htmlFor="fund-active">{t('Active (off closes the account)')}</Label>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-policy">{t('Policy number')}</Label>
              <Input
                id="fund-policy"
                value={form.policyNumber}
                onChange={event => set('policyNumber', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-member">{t('Member id')}</Label>
              <Input
                id="fund-member"
                value={form.memberId}
                onChange={event => set('memberId', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fund-start">{t('Joined the fund')}</Label>
              <Input
                id="fund-start"
                type="date"
                value={form.fundStartDate}
                onChange={event => set('fundStartDate', event.target.value)}
              />
            </div>
            {numberField('salaryCap', t('Salary cap (₪)'))}
            {numberField('employeeRate', t('Employee %'))}
            {numberField('employerRate', t('Employer %'))}
            {kind === PayrollFundKind.Pension && (
              <>
                {numberField('severanceRate', t('Severance %'))}
                {numberField('disabilityRate', t('Disability %'))}
                <div className="flex items-center gap-2 self-end pb-2">
                  <Switch
                    id="fund-section14"
                    checked={form.section14}
                    onCheckedChange={checked => set('section14', checked)}
                  />
                  <Label htmlFor="fund-section14">{t('Section 14')}</Label>
                </div>
                {form.section14 && (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="fund-section14-from">{t('Section 14 applies from')}</Label>
                      <Input
                        id="fund-section14-from"
                        type="date"
                        aria-describedby="fund-section14-from-hint"
                        value={form.section14From}
                        onChange={event => set('section14From', event.target.value)}
                      />
                      <p id="fund-section14-from-hint" className="text-xs text-gray-500">
                        {t('Leave empty if it applies from the first day of work.')}
                      </p>
                    </div>
                    {numberField('section14Coverage', t('Section 14 coverage %'))}
                  </>
                )}
              </>
            )}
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
