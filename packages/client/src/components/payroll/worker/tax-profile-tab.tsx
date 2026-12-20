import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useQuery } from 'urql';
import {
  AcademicDegreeKind,
  MaritalStatus,
  OtherIncomeKind,
  PayrollWorkerCreditPointsDocument,
} from '../../../gql/graphql.js';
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
import type { TaxProfileVersion } from './types.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollWorkerCreditPoints($id: UUID!, $year: Int!) {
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
  [MaritalStatus.Single]: 'Single',
  [MaritalStatus.Married]: 'Married',
  [MaritalStatus.Divorced]: 'Divorced',
  [MaritalStatus.Widowed]: 'Widowed',
  [MaritalStatus.Separated]: 'Separated',
};

const DEGREE_LABELS: Record<AcademicDegreeKind, string> = {
  [AcademicDegreeKind.Bachelor]: 'Bachelor',
  [AcademicDegreeKind.Master]: 'Master',
  [AcademicDegreeKind.Doctorate]: 'Doctorate',
  [AcademicDegreeKind.ProfessionalCertificate]: 'Professional certificate',
};

const OTHER_INCOME_LABELS: Record<OtherIncomeKind, string> = {
  [OtherIncomeKind.OtherEmployer]: 'Another employer',
  [OtherIncomeKind.PartialJob]: 'Partial job',
  [OtherIncomeKind.Allowance]: 'Allowance',
  [OtherIncomeKind.Scholarship]: 'Scholarship',
  [OtherIncomeKind.Pension]: 'Pension',
  [OtherIncomeKind.Other]: 'Other',
};

type Props = {
  workerId: string;
  profiles: TaxProfileVersion[];
  canEdit: boolean;
  onChange: () => void;
};

/** Form 101 facts per tax year, and the credit points they give. */
export function TaxProfileTab({ workerId, profiles, canEdit, onChange }: Props): ReactElement {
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
      [...profiles]
        .filter(profile => profile.taxYear < year)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0],
    [profiles, year],
  );
  const [{ data: creditData }] = useQuery({
    query: PayrollWorkerCreditPointsDocument,
    variables: { id: workerId, year },
  });
  const latestPayslip = [...(creditData?.worker?.payslips ?? [])].sort((a, b) =>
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
            {current ? 'New version' : `Add ${year} profile`}
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-gray-500">
              Credit points by the Tax Authority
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
            <CardTitle className="text-sm text-gray-500">Credit points used in payroll</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col">
            <span className="text-2xl font-semibold tabular-nums">
              {latestPayslip ? formatNumber(latestPayslip.creditPoints) : '—'}
            </span>
            {latestPayslip && (
              <span className="text-xs text-gray-500">
                on the payslip of {formatMonth(latestPayslip.month)}
              </span>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-gray-500">Signed Form 101</CardTitle>
          </CardHeader>
          <CardContent>
            {current?.signedAt ? (
              <span>Signed {current.signedAt}</span>
            ) : (
              <span className="text-amber-700">Not signed for {year}</span>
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
          No tax profile for {year}.
          {previousYear ? ` The last one is of ${previousYear.taxYear}.` : ''}
        </p>
      ) : (
        versions.map((version, index) => (
          <TaxProfileCard key={version.id} profile={version} current={index === 0} />
        ))
      )}
    </div>
  );
}

function yesNo(value: boolean | null | undefined): string {
  if (value == null) {
    return '—';
  }
  return value ? 'Yes' : 'No';
}

function TaxProfileCard({
  profile,
  current,
}: {
  profile: TaxProfileVersion;
  current: boolean;
}): ReactElement {
  const facts: [string, string][] = [
    ['Marital status', profile.maritalStatus ? MARITAL_LABELS[profile.maritalStatus] : '—'],
    ['Spouse has income', yesNo(profile.spouseHasIncome)],
    ['Single parent', yesNo(profile.singleParent)],
    ['Disabled', yesNo(profile.disabled)],
    ['Main employer', yesNo(profile.mainEmployer)],
    [
      'Other income',
      profile.hasOtherIncome
        ? profile.otherIncomeKind
          ? OTHER_INCOME_LABELS[profile.otherIncomeKind]
          : 'Yes'
        : 'No',
    ],
    ['New immigrant since', profile.newImmigrantSince ?? '—'],
    ['Returning resident since', profile.returningResidentSince ?? '—'],
    [
      'Discharged soldier',
      profile.dischargedSoldierRelease
        ? `${profile.dischargedSoldierRelease}${profile.militaryServiceMonths ? ` (${profile.militaryServiceMonths} months)` : ''}`
        : '—',
    ],
    [
      'Eligible town',
      profile.eligibleTown
        ? `${profile.eligibleTown}${profile.eligibleTownSince ? ` since ${profile.eligibleTownSince}` : ''}`
        : '—',
    ],
    ['Pays alimony', yesNo(profile.paysAlimony)],
  ];

  return (
    <Card data-testid="tax-profile-version">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          {profile.taxYear}, from {formatMonth(profile.effectiveFrom)}
          {current && <Badge variant="secondary">Current</Badge>}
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
              Children ({profile.children.length})
            </h4>
            <ul className="flex flex-col gap-0.5">
              {profile.children.map(child => (
                <li key={child.birthDate}>
                  Born {child.birthDate}
                  {child.inCustody ? ', in custody' : ''}
                  {child.receivesChildAllowance ? ', child allowance' : ''}
                  {child.disabled ? ', disabled' : ''}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1 text-xs font-semibold text-gray-500">Degrees</h4>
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
              Tax coordination certificates
            </h4>
            <ul className="flex flex-col gap-0.5">
              {profile.coordinationCertificates.map(certificate => (
                <li key={`${certificate.reference}-${certificate.validFrom}`}>
                  {certificate.reference ?? 'Certificate'}: {certificate.validFrom} –{' '}
                  {certificate.validTo}
                  {certificate.taxRate == null ? '' : `, ${formatPercent(certificate.taxRate)}`}
                  {certificate.creditPointsHere == null
                    ? ''
                    : `, ${formatNumber(certificate.creditPointsHere)} points here`}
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
    'You have an unsaved new tax profile. Discard it and leave?',
  );
  const { fetching, execute } = useAddEmployeeTaxProfile();
  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));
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
  ): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`tax-${key}`}>{label}</Label>
      <Input
        id={`tax-${key}`}
        value={form[key] as string}
        onChange={event => set(key, event.target.value as never)}
        {...props}
      />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Tax profile for {year} (Form 101)</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-4">
            {input('effectiveFrom', 'Effective from', {
              type: 'month',
              min: `${year}-01`,
              max: `${year}-12`,
              required: true,
            })}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tax-marital">Marital status</Label>
              <Select
                value={form.maritalStatus}
                onValueChange={value => set('maritalStatus', value as MaritalStatus)}
              >
                <SelectTrigger id="tax-marital">
                  <SelectValue placeholder="Choose" />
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
            {input('authorityCreditPoints', 'Credit points by the Tax Authority', {
              type: 'number',
              step: '0.25',
            })}
            {input('signedAt', 'Form 101 signed on', { type: 'date' })}
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            {toggle('spouseHasIncome', 'Spouse has income')}
            {toggle('singleParent', 'Single parent')}
            {toggle('disabled', 'Disabled (or blind)')}
            {toggle('paysAlimony', 'Pays alimony')}
            {toggle('mainEmployer', 'This is the main employer')}
            {toggle('hasOtherIncome', 'Has other income')}
            {form.hasOtherIncome && (
              <Select
                value={form.otherIncomeKind}
                onValueChange={value => set('otherIncomeKind', value as OtherIncomeKind)}
              >
                <SelectTrigger aria-label="Other income kind">
                  <SelectValue placeholder="Kind of other income" />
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
            {input('newImmigrantSince', 'New immigrant since', { type: 'date' })}
            {input('returningResidentSince', 'Returning resident since', { type: 'date' })}
            {input('dischargedSoldierRelease', 'Discharged from service on', { type: 'date' })}
            {input('militaryServiceMonths', 'Months of service', { type: 'number' })}
            {input('eligibleTown', 'Eligible town')}
            {input('eligibleTownSince', 'Living there since', { type: 'date' })}
          </div>

          <ListEditor
            label="Children"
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
                <Cell label="Birth date">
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
                  In custody
                </Label>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={child.receivesChildAllowance}
                    onCheckedChange={checked =>
                      update({ receivesChildAllowance: checked === true })
                    }
                  />
                  Child allowance
                </Label>
                <Label className="flex items-center gap-1 pb-2 text-xs font-normal">
                  <Checkbox
                    checked={child.disabled}
                    onCheckedChange={checked => update({ disabled: checked === true })}
                  />
                  Disabled
                </Label>
              </>
            )}
          />

          <ListEditor
            label="Academic degrees"
            items={form.degrees}
            onChange={items => set('degrees', items)}
            create={() => ({ kind: AcademicDegreeKind.Bachelor, completedOn: '' })}
            renderItem={(degree, update) => (
              <>
                <Cell label="Degree">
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
                <Cell label="Completed on">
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
            label="Tax coordination certificates (תיאום מס)"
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
                <Cell label="Reference">
                  <Input
                    className="w-32"
                    value={certificate.reference}
                    onChange={event => update({ reference: event.target.value })}
                  />
                </Cell>
                <Cell label="Valid from">
                  <Input
                    type="date"
                    value={certificate.validFrom}
                    onChange={event => update({ validFrom: event.target.value })}
                  />
                </Cell>
                <Cell label="Valid to">
                  <Input
                    type="date"
                    value={certificate.validTo}
                    onChange={event => update({ validTo: event.target.value })}
                  />
                </Cell>
                <Cell label="Tax rate %">
                  <Input
                    type="number"
                    step="0.01"
                    className="w-24"
                    value={certificate.taxRate}
                    onChange={event => update({ taxRate: event.target.value })}
                  />
                </Cell>
                <Cell label="Credit points here">
                  <Input
                    type="number"
                    step="0.25"
                    className="w-24"
                    value={certificate.creditPointsHere}
                    onChange={event => update({ creditPointsHere: event.target.value })}
                  />
                </Cell>
                <Cell label="Ceiling (₪)">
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
            <Label htmlFor="tax-notes">Notes</Label>
            <Textarea
              id="tax-notes"
              value={form.notes}
              onChange={event => set('notes', event.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || fetching}>
              Save tax profile
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
