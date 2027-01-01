import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { AcademicDegreeKind, MaritalStatus, OtherIncomeKind } from '../../../gql/schema-types.js';
import {
  formatMonth,
  formatNumber,
  formatPercent,
  isPayrollMonth,
  parseOptionalNumber,
  toTimelessDate,
} from '../../../helpers/payroll.js';
import { useAddEmployeeTaxProfile } from '../../../hooks/use-payroll-worker-mutations.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { t } from '../../../i18n/index.js';
import type {
  TaxProfileTab_worker$data,
  TaxProfileTab_worker$key,
} from '../../../relay/__generated__/TaxProfileTab_worker.graphql.js';
import type { TaxProfileTabCreditPointsQuery } from '../../../relay/__generated__/TaxProfileTabCreditPointsQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { Textarea } from '../../ui/textarea.js';
import { YearStepper } from '../period-pickers.js';
import { Cell, ListEditor } from './list-editor.js';

const workerFragment = graphql`
  fragment TaxProfileTab_worker on Worker {
    id
    taxProfiles {
      id
      taxYear
      effectiveFrom
      maritalStatus
      spouseHasIncome
      singleParent
      soleParent
      childMaintenancePercent
      combatReserveDaysPreviousYear
      children {
        birthDate
        inCustody
        receivesChildAllowance
        disabled
      }
      disabled
      newImmigrantSince
      returningResidentSince
      dischargedSoldierRelease
      militaryServiceMonths
      degrees {
        kind
        completedOn
      }
      eligibleTown
      eligibleTownSince
      paysAlimony
      mainEmployer
      hasOtherIncome
      otherIncomeKind
      coordinationCertificates {
        reference
        validFrom
        validTo
        taxRate
        creditPointsHere
        ceilingAmount
      }
      authorityCreditPoints
      signedAt
      notes
    }
  }
`;

type TaxProfileVersion = TaxProfileTab_worker$data['taxProfiles'][number];

const creditPointsQuery = graphql`
  query TaxProfileTabCreditPointsQuery($id: UUID!, $year: Int!) {
    worker(id: $id) {
      id
      payslips(year: $year) {
        id
        month
        creditPoints
      }
    }
  }
`;

const MARITAL_LABELS: Record<MaritalStatus, string> = {
  [MaritalStatus.Single]: t('Single'),
  [MaritalStatus.Married]: t('Married'),
  [MaritalStatus.Divorced]: t('Divorced'),
  [MaritalStatus.Widowed]: t('Widowed'),
  [MaritalStatus.Separated]: t('Separated'),
};

const DEGREE_LABELS: Record<AcademicDegreeKind, string> = {
  [AcademicDegreeKind.Bachelor]: t('Bachelor'),
  [AcademicDegreeKind.Master]: t('Master'),
  [AcademicDegreeKind.Doctorate]: t('Doctorate'),
  [AcademicDegreeKind.ProfessionalCertificate]: t('Professional certificate'),
};

const OTHER_INCOME_LABELS: Record<OtherIncomeKind, string> = {
  [OtherIncomeKind.OtherEmployer]: t('Another employer'),
  [OtherIncomeKind.PartialJob]: t('Partial job'),
  [OtherIncomeKind.Allowance]: t('Allowance'),
  [OtherIncomeKind.Scholarship]: t('Scholarship'),
  [OtherIncomeKind.Pension]: t('Pension'),
  [OtherIncomeKind.Other]: t('Other'),
};

type Props = {
  worker: TaxProfileTab_worker$key;
  canEdit: boolean;
  onChange: () => void;
};

/** Form 101 facts per tax year, and the credit points they give. */
export function TaxProfileTab({ worker, canEdit, onChange }: Props): ReactElement {
  const { id: workerId, taxProfiles: profiles } = useFragment(workerFragment, worker);
  const [year, setYear] = useState(new Date().getFullYear());
  const [adding, setAdding] = useState(false);
  const versions = useMemo(
    () =>
      profiles
        .filter(profile => profile.taxYear === year)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom)),
    [profiles, year],
  );
  const previousYear = useMemo(
    () =>
      profiles
        .filter(profile => profile.taxYear < year)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0],
    [profiles, year],
  );
  const [{ data: creditData }] = useSectionQuery<TaxProfileTabCreditPointsQuery>(
    creditPointsQuery,
    { id: workerId, year },
  );
  const latestPayslip = creditData?.worker?.payslips.toSorted((a, b) =>
    b.month.localeCompare(a.month),
  )[0];
  const current = versions[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <YearStepper year={year} onChange={setYear} />
        {canEdit && !adding && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            {current ? t('New version') : t('Add {year} profile', { year })}
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-gray-500">
              {t('Credit points by the Tax Authority')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {current?.authorityCreditPoints == null
              ? '—'
              : formatNumber(current.authorityCreditPoints)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-gray-500">
              {t('Credit points used in payroll')}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col">
            <span className="text-2xl font-semibold tabular-nums">
              {latestPayslip ? formatNumber(latestPayslip.creditPoints) : '—'}
            </span>
            {latestPayslip && (
              <span className="text-xs text-gray-500">
                {t('on the payslip of {month}', { month: formatMonth(latestPayslip.month) })}
              </span>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-gray-500">{t('Signed Form 101')}</CardTitle>
          </CardHeader>
          <CardContent>
            {current?.signedAt ? (
              <span>{t('Signed {date}', { date: current.signedAt })}</span>
            ) : (
              <span className="text-amber-700">{t('Not signed for {year}', { year })}</span>
            )}
          </CardContent>
        </Card>
      </div>

      {adding && (
        <TaxProfileForm
          workerId={workerId}
          year={year}
          base={current ?? previousYear}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChange();
          }}
        />
      )}

      {versions.length === 0 ? (
        <p className="text-gray-500">
          {t('No tax profile for {year}.', { year })}
          {previousYear
            ? ` ${t('The last one is of {year}.', { year: previousYear.taxYear })}`
            : ''}
        </p>
      ) : (
        versions.map((version, index) => (
          <TaxProfileCard key={version.id} profile={version} current={index === 0} />
        ))
      )}
    </div>
  );
}

/** The first tax year whose credit points count the combat reserve duty of the year before. */
const FIRST_COMBAT_RESERVE_YEAR = 2026;

function yesNo(value: boolean | null | undefined): string {
  if (value == null) {
    return '—';
  }
  return value ? t('Yes') : t('No');
}

function TaxProfileCard({
  profile,
  current,
}: {
  profile: TaxProfileVersion;
  current: boolean;
}): ReactElement {
  const facts: [string, string][] = [
    [t('Marital status'), profile.maritalStatus ? MARITAL_LABELS[profile.maritalStatus] : '—'],
    [t('Spouse has income'), yesNo(profile.spouseHasIncome)],
    [t('Single parent'), yesNo(profile.singleParent)],
    [t('Sole parent (other died or not registered)'), yesNo(profile.soleParent)],
    [
      t('Share in the cost of children with the other parent'),
      profile.childMaintenancePercent == null
        ? '—'
        : formatPercent(profile.childMaintenancePercent),
    ],
    [t('Disabled'), yesNo(profile.disabled)],
    [t('Main employer'), yesNo(profile.mainEmployer)],
    [
      t('Other income'),
      profile.hasOtherIncome
        ? profile.otherIncomeKind
          ? OTHER_INCOME_LABELS[profile.otherIncomeKind]
          : t('Yes')
        : t('No'),
    ],
    [t('New immigrant since'), profile.newImmigrantSince ?? '—'],
    [t('Returning resident since'), profile.returningResidentSince ?? '—'],
    [
      t('Discharged soldier'),
      profile.dischargedSoldierRelease
        ? `${profile.dischargedSoldierRelease}${profile.militaryServiceMonths ? ` (${t('{count} months', { count: profile.militaryServiceMonths })})` : ''}`
        : '—',
    ],
    [
      t('Eligible town'),
      profile.eligibleTown
        ? `${profile.eligibleTown}${profile.eligibleTownSince ? ` ${t('since {date}', { date: profile.eligibleTownSince })}` : ''}`
        : '—',
    ],
    [t('Pays alimony to a former spouse'), yesNo(profile.paysAlimony)],
  ];
  if (profile.taxYear >= FIRST_COMBAT_RESERVE_YEAR) {
    facts.push([
      t('Combat reserve days in {year}', { year: profile.taxYear - 1 }),
      profile.combatReserveDaysPreviousYear == null
        ? '—'
        : String(profile.combatReserveDaysPreviousYear),
    ]);
  }

  return (
    <Card data-testid="tax-profile-version">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          {t('{year}, from {month}', {
            year: profile.taxYear,
            month: formatMonth(profile.effectiveFrom),
          })}
          {current && <Badge variant="secondary">{t('Current')}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-xs text-gray-500">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <h4 className="mb-1 text-xs font-semibold text-gray-500">
              {t('Children ({count})', { count: profile.children.length })}
            </h4>
            <ul className="flex flex-col gap-0.5">
              {profile.children.map(child => (
                <li key={child.birthDate}>
                  {t('Born {date}', { date: child.birthDate })}
                  {child.inCustody ? `, ${t('in custody')}` : ''}
                  {child.receivesChildAllowance ? `, ${t('child allowance')}` : ''}
                  {child.disabled ? `, ${t('disabled')}` : ''}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1 text-xs font-semibold text-gray-500">{t('Degrees')}</h4>
            <ul className="flex flex-col gap-0.5">
              {profile.degrees.map(degree => (
                <li key={`${degree.kind}-${degree.completedOn}`}>
                  {DEGREE_LABELS[degree.kind]}, {degree.completedOn}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1 text-xs font-semibold text-gray-500">
              {t('Tax coordination certificates')}
            </h4>
            <ul className="flex flex-col gap-0.5">
              {profile.coordinationCertificates.map(certificate => (
                <li key={`${certificate.reference}-${certificate.validFrom}`}>
                  {certificate.reference ?? t('Certificate')}: {certificate.validFrom} –{' '}
                  {certificate.validTo}
                  {certificate.taxRate == null ? '' : `, ${formatPercent(certificate.taxRate)}`}
                  {certificate.creditPointsHere == null
                    ? ''
                    : `, ${t('{count} points here', { count: formatNumber(certificate.creditPointsHere) })}`}
                </li>
              ))}
            </ul>
          </div>
        </div>
        {profile.notes && <p className="text-gray-600">{profile.notes}</p>}
      </CardContent>
    </Card>
  );
}

type Child = {
  birthDate: string;
  inCustody: boolean;
  receivesChildAllowance: boolean;
  disabled: boolean;
};
type Degree = { kind: AcademicDegreeKind; completedOn: string };
type Certificate = {
  reference: string;
  validFrom: string;
  validTo: string;
  taxRate: string;
  creditPointsHere: string;
  ceilingAmount: string;
};

type FormState = {
  effectiveFrom: string;
  maritalStatus: MaritalStatus | '';
  spouseHasIncome: boolean;
  singleParent: boolean;
  soleParent: boolean;
  childMaintenancePercent: string;
  combatReserveDaysPreviousYear: string;
  children: Child[];
  disabled: boolean;
  newImmigrantSince: string;
  returningResidentSince: string;
  dischargedSoldierRelease: string;
  militaryServiceMonths: string;
  degrees: Degree[];
  eligibleTown: string;
  eligibleTownSince: string;
  paysAlimony: boolean;
  mainEmployer: boolean;
  hasOtherIncome: boolean;
  otherIncomeKind: OtherIncomeKind | '';
  coordinationCertificates: Certificate[];
  authorityCreditPoints: string;
  signedAt: string;
  notes: string;
};

function fromProfile(year: number, profile: TaxProfileVersion | undefined): FormState {
  return {
    effectiveFrom: `${year}-01`,
    maritalStatus: profile?.maritalStatus ?? '',
    spouseHasIncome: profile?.spouseHasIncome ?? false,
    singleParent: profile?.singleParent ?? false,
    soleParent: profile?.soleParent ?? false,
    childMaintenancePercent:
      profile?.childMaintenancePercent == null ? '' : String(profile.childMaintenancePercent),
    // Reserve days are per year: never carried over.
    combatReserveDaysPreviousYear:
      profile?.taxYear === year && profile.combatReserveDaysPreviousYear != null
        ? String(profile.combatReserveDaysPreviousYear)
        : '',
    children:
      profile?.children.map(child => ({
        birthDate: child.birthDate,
        inCustody: child.inCustody,
        receivesChildAllowance: child.receivesChildAllowance,
        disabled: child.disabled,
      })) ?? [],
    disabled: profile?.disabled ?? false,
    newImmigrantSince: profile?.newImmigrantSince ?? '',
    returningResidentSince: profile?.returningResidentSince ?? '',
    dischargedSoldierRelease: profile?.dischargedSoldierRelease ?? '',
    militaryServiceMonths:
      profile?.militaryServiceMonths == null ? '' : String(profile.militaryServiceMonths),
    degrees:
      profile?.degrees.map(degree => ({ kind: degree.kind, completedOn: degree.completedOn })) ??
      [],
    eligibleTown: profile?.eligibleTown ?? '',
    eligibleTownSince: profile?.eligibleTownSince ?? '',
    paysAlimony: profile?.paysAlimony ?? false,
    mainEmployer: profile?.mainEmployer ?? true,
    hasOtherIncome: profile?.hasOtherIncome ?? false,
    otherIncomeKind: profile?.otherIncomeKind ?? '',
    // Certificates are per year: never carried over.
    coordinationCertificates:
      profile?.taxYear === year
        ? profile.coordinationCertificates.map(certificate => ({
            reference: certificate.reference ?? '',
            validFrom: certificate.validFrom,
            validTo: certificate.validTo,
            taxRate: certificate.taxRate == null ? '' : String(certificate.taxRate),
            creditPointsHere:
              certificate.creditPointsHere == null ? '' : String(certificate.creditPointsHere),
            ceilingAmount:
              certificate.ceilingAmount == null ? '' : String(certificate.ceilingAmount),
          }))
        : [],
    authorityCreditPoints:
      profile?.taxYear === year && profile.authorityCreditPoints != null
        ? String(profile.authorityCreditPoints)
        : '',
    signedAt: profile?.taxYear === year ? (profile.signedAt ?? '') : '',
    notes: '',
  };
}

function TaxProfileForm({
  workerId,
  year,
  base,
  onCancel,
  onSaved,
}: {
  workerId: string;
  year: number;
  base: TaxProfileVersion | undefined;
  onCancel: () => void;
  onSaved: () => void;
}): ReactElement {
  const [form, setForm] = useState<FormState>(() => fromProfile(year, base));
  // Plain data, compared with what the form opened with: comparing the serialized forms is exact
  useUnsavedChangesGuard(
    JSON.stringify(form) !== JSON.stringify(fromProfile(year, base)),
    t('You have an unsaved new tax profile. Discard it and leave?'),
  );
  const { fetching, execute } = useAddEmployeeTaxProfile();
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));
  const childElsewhere = form.children.some(child => !child.inCustody);
  const valid = isPayrollMonth(form.effectiveFrom) && form.effectiveFrom.startsWith(String(year));

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const saved = await execute({
      workerId,
      input: {
        taxYear: year,
        effectiveFrom: form.effectiveFrom,
        maritalStatus: form.maritalStatus || null,
        spouseHasIncome: form.spouseHasIncome,
        singleParent: form.singleParent,
        soleParent: form.soleParent,
        childMaintenancePercent: childElsewhere
          ? parseOptionalNumber(form.childMaintenancePercent)
          : null,
        combatReserveDaysPreviousYear: parseOptionalNumber(form.combatReserveDaysPreviousYear),
        children: form.children
          .filter(child => child.birthDate)
          .map(child => ({
            birthDate: toTimelessDate(child.birthDate)!,
            inCustody: child.inCustody,
            receivesChildAllowance: child.receivesChildAllowance,
            disabled: child.disabled,
          })),
        disabled: form.disabled,
        newImmigrantSince: toTimelessDate(form.newImmigrantSince),
        returningResidentSince: toTimelessDate(form.returningResidentSince),
        dischargedSoldierRelease: toTimelessDate(form.dischargedSoldierRelease),
        militaryServiceMonths: parseOptionalNumber(form.militaryServiceMonths),
        degrees: form.degrees
          .filter(degree => degree.completedOn)
          .map(degree => ({
            kind: degree.kind,
            completedOn: toTimelessDate(degree.completedOn)!,
          })),
        eligibleTown: form.eligibleTown.trim() || null,
        eligibleTownSince: toTimelessDate(form.eligibleTownSince),
        paysAlimony: form.paysAlimony,
        mainEmployer: form.mainEmployer,
        hasOtherIncome: form.hasOtherIncome,
        otherIncomeKind: form.hasOtherIncome ? form.otherIncomeKind || null : null,
        coordinationCertificates: form.coordinationCertificates
          .filter(certificate => certificate.validFrom && certificate.validTo)
          .map(certificate => ({
            reference: certificate.reference.trim() || null,
            validFrom: toTimelessDate(certificate.validFrom)!,
            validTo: toTimelessDate(certificate.validTo)!,
            taxRate: parseOptionalNumber(certificate.taxRate),
            creditPointsHere: parseOptionalNumber(certificate.creditPointsHere),
            ceilingAmount: parseOptionalNumber(certificate.ceilingAmount),
          })),
        authorityCreditPoints: parseOptionalNumber(form.authorityCreditPoints),
        signedAt: toTimelessDate(form.signedAt),
        notes: form.notes.trim() || null,
      },
    });
    if (saved) {
      onSaved();
    }
  };

  const toggle = (key: keyof FormState, label: string): ReactElement => (
    <div className="flex items-center gap-2">
      <Switch
        id={`tax-${key}`}
        checked={form[key] as boolean}
        onCheckedChange={checked => set(key, checked as never)}
      />
      <Label htmlFor={`tax-${key}`}>{label}</Label>
    </div>
  );
  const input = (
    key: keyof FormState,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    hint?: string,
  ): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`tax-${key}`}>{label}</Label>
      <Input
        id={`tax-${key}`}
        value={form[key] as string}
        onChange={event => set(key, event.target.value as never)}
        aria-describedby={hint ? `tax-${key}-hint` : undefined}
        {...props}
      />
      {hint && (
        <p id={`tax-${key}-hint`} className="text-xs text-gray-500">
          {hint}
        </p>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t('Tax profile for {year} (Form 101)', { year })}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-4">
            {input('effectiveFrom', t('Effective from'), {
              type: 'month',
              min: `${year}-01`,
              max: `${year}-12`,
              required: true,
            })}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tax-marital">{t('Marital status')}</Label>
              <Select
                value={form.maritalStatus}
                onValueChange={value => set('maritalStatus', value as MaritalStatus)}
              >
                <SelectTrigger id="tax-marital">
                  <SelectValue placeholder={t('Choose')} />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(MaritalStatus).map(status => (
                    <SelectItem key={status} value={status}>
                      {MARITAL_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {input('authorityCreditPoints', t('Credit points by the Tax Authority'), {
              type: 'number',
              step: '0.25',
            })}
            {input('signedAt', t('Form 101 signed on'), { type: 'date' })}
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            {toggle('spouseHasIncome', t('Spouse has income'))}
            {toggle('singleParent', t('Single parent'))}
            {toggle('soleParent', t('Sole parent (other died or not registered)'))}
            {toggle('disabled', t('Disabled (or blind)'))}
            {toggle('paysAlimony', t('Pays alimony to a former spouse'))}
            {toggle('mainEmployer', t('This is the main employer'))}
            {toggle('hasOtherIncome', t('Has other income'))}
            {form.hasOtherIncome && (
              <Select
                value={form.otherIncomeKind}
                onValueChange={value => set('otherIncomeKind', value as OtherIncomeKind)}
              >
                <SelectTrigger aria-label={t('Other income kind')}>
                  <SelectValue placeholder={t('Kind of other income')} />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(OtherIncomeKind).map(kind => (
                    <SelectItem key={kind} value={kind}>
                      {OTHER_INCOME_LABELS[kind]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            {input('newImmigrantSince', t('New immigrant since'), { type: 'date' })}
            {input('returningResidentSince', t('Returning resident since'), { type: 'date' })}
            {input('dischargedSoldierRelease', t('Discharged from service on'), { type: 'date' })}
            {input(
              'militaryServiceMonths',
              t('Months of service'),
              { type: 'number' },
              form.dischargedSoldierRelease
                ? t(
                    "Needed for the discharged soldier's credit points. Without it, payroll gives none.",
                  )
                : undefined,
            )}
            {input('eligibleTown', t('Eligible town'))}
            {input('eligibleTownSince', t('Living there since'), { type: 'date' })}
            {year >= FIRST_COMBAT_RESERVE_YEAR &&
              input(
                'combatReserveDaysPreviousYear',
                t('Combat reserve days in {year}', { year: year - 1 }),
                { type: 'number', min: 0, max: 366, step: 1 },
              )}
          </div>

          <ListEditor
            label={t('Children')}
            items={form.children}
            onChange={items => set('children', items)}
            create={() => ({
              birthDate: '',
              inCustody: true,
              receivesChildAllowance: true,
              disabled: false,
            })}
            renderItem={(child, update) => (
              <>
                <Cell label={t('Birth date')}>
                  <Input
                    type="date"
                    value={child.birthDate}
                    onChange={event => update({ birthDate: event.target.value })}
                  />
                </Cell>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={child.inCustody}
                    onCheckedChange={checked => update({ inCustody: checked === true })}
                  />
                  {t('In custody')}
                </Label>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={child.receivesChildAllowance}
                    onCheckedChange={checked =>
                      update({ receivesChildAllowance: checked === true })
                    }
                  />
                  {t('Child allowance')}
                </Label>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={child.disabled}
                    onCheckedChange={checked => update({ disabled: checked === true })}
                  />
                  {t('Disabled')}
                </Label>
              </>
            )}
          />

          {childElsewhere &&
            input(
              'childMaintenancePercent',
              t('Share in the cost of children with the other parent (%)'),
              { type: 'number', min: 0, max: 100, step: '0.01', className: 'w-32' },
            )}

          <ListEditor
            label={t('Academic degrees')}
            items={form.degrees}
            onChange={items => set('degrees', items)}
            create={() => ({ kind: AcademicDegreeKind.Bachelor, completedOn: '' })}
            renderItem={(degree, update) => (
              <>
                <Cell label={t('Degree')}>
                  <Select
                    value={degree.kind}
                    onValueChange={value => update({ kind: value as AcademicDegreeKind })}
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(AcademicDegreeKind).map(kind => (
                        <SelectItem key={kind} value={kind}>
                          {DEGREE_LABELS[kind]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Cell>
                <Cell label={t('Completed on')}>
                  <Input
                    type="date"
                    value={degree.completedOn}
                    onChange={event => update({ completedOn: event.target.value })}
                  />
                </Cell>
              </>
            )}
          />

          <ListEditor
            label={t('Tax coordination certificates (תיאום מס)')}
            items={form.coordinationCertificates}
            onChange={items => set('coordinationCertificates', items)}
            create={() => ({
              reference: '',
              validFrom: `${year}-01-01`,
              validTo: `${year}-12-31`,
              taxRate: '',
              creditPointsHere: '',
              ceilingAmount: '',
            })}
            renderItem={(certificate, update) => (
              <>
                <Cell label={t('Reference')}>
                  <Input
                    className="w-32"
                    value={certificate.reference}
                    onChange={event => update({ reference: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Valid from')}>
                  <Input
                    type="date"
                    value={certificate.validFrom}
                    onChange={event => update({ validFrom: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Valid to')}>
                  <Input
                    type="date"
                    value={certificate.validTo}
                    onChange={event => update({ validTo: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Tax rate %')}>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-24"
                    value={certificate.taxRate}
                    onChange={event => update({ taxRate: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Credit points here')}>
                  <Input
                    type="number"
                    step="0.25"
                    className="w-24"
                    value={certificate.creditPointsHere}
                    onChange={event => update({ creditPointsHere: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Ceiling (₪)')}>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-32"
                    value={certificate.ceilingAmount}
                    onChange={event => update({ ceilingAmount: event.target.value })}
                  />
                </Cell>
              </>
            )}
          />

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tax-notes">{t('Notes')}</Label>
            <Textarea
              id="tax-notes"
              value={form.notes}
              onChange={event => set('notes', event.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!valid || fetching}>
              {t('Save tax profile')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
