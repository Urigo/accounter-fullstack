import { useCallback, type ReactElement } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { PayrollWorkerDocument, WorkerEmploymentType } from '../../../gql/graphql.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  formatIls,
  formatPercent,
  toPayrollMonth,
} from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import {
  WORKER_DEFAULT_TAB,
  WORKER_TAB_LABELS,
  WORKER_TABS,
  type WorkerTab,
} from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Badge } from '../../ui/badge.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { FundsTab } from './funds-tab.js';
import { LeaveBalancesTab } from './leave-balances-tab.js';
import { MonthInputsTab } from './month-inputs-tab.js';
import { PayslipsTab } from './payslips-tab.js';
import { PensionTab } from './pension-tab.js';
import { ProfileTab } from './profile-tab.js';
import { TaxProfileTab } from './tax-profile-tab.js';
import { TermsTab } from './terms-tab.js';
import { WorkerActions } from './worker-actions.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query PayrollWorker($id: UUID!, $inputsFrom: String) {
    worker(id: $id) {
      id
      name
      firstName
      lastName
      employmentType
      nationalId
      birthDate
      gender
      email
      phone
      address
      israelResident
      controllingShareholder
      rndEmployee
      startDate
      endDate
      active
      provider
      deelContractId
      currency
      notes
      hasLogin
      invitationPending
      bankAccount {
        bankNumber
        branchNumber
        accountNumber
      }
      payslipConsent {
        consentedAt
        method
      }
      terms {
        id
        effectiveFrom
        baseSalary
        jobPercentage
        payBasis
      }
      termsHistory {
        id
        effectiveFrom
        payBasis
        baseSalary
        currency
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
        salaryCap
        notes
      }
      taxProfiles {
        id
        taxYear
        effectiveFrom
        maritalStatus
        spouseHasIncome
        singleParent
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
          notes
        }
        authorityCreditPoints
        signedDocumentId
        signedAt
        notes
      }
      monthInputs(fromMonth: $inputsFrom) {
        id
        month
        status
        workDays
        workHours
        vacationDays
        sickDays
        reserveDays
        payItems {
          code
          label
          amount
          pensionable
          taxable
        }
        otherEmployerSalary
        otherEmployerTax
        reserveDutyPay
        employeeNote
        ownerNote
        submittedAt
        approvedAt
      }
    }
  }
`;

/** The tabs a worker of this kind has: only Israeli employees are paid through payroll runs. */
export function workerTabsFor(employmentType: WorkerEmploymentType): readonly WorkerTab[] {
  return employmentType === WorkerEmploymentType.IsraeliEmployee ? WORKER_TABS : ['profile'];
}

function parseTab(value: string | null, allowed: readonly WorkerTab[]): WorkerTab {
  return allowed.includes(value as WorkerTab) ? (value as WorkerTab) : WORKER_DEFAULT_TAB;
}

/** Month inputs are listed for the last two years. */
function inputsFrom(): string {
  const today = new Date();
  return toPayrollMonth(new Date(today.getFullYear() - 2, today.getMonth(), 1));
}

export function WorkerScreen(): ReactElement {
  const { workerId = '' } = useParams<{ workerId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isOwner } = usePayrollRole();
  const [{ data, fetching, error }, refetch] = useQuery({
    query: PayrollWorkerDocument,
    variables: { id: workerId, inputsFrom: inputsFrom() },
  });
  const onChange = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]);

  const worker = data?.worker;
  if (!worker) {
    return (
      <PageLayout title="Worker">
        {fetching ? (
          <div className="flex justify-center">
            <AccounterBarSpinner />
          </div>
        ) : error ? (
          <PayrollErrorAlert error={error} subject="the worker" />
        ) : (
          <p className="text-gray-500">No such worker.</p>
        )}
      </PageLayout>
    );
  }

  const tabs = workerTabsFor(worker.employmentType);
  const tab = parseTab(searchParams.get('tab'), tabs);
  const isIsraeli = worker.employmentType === WorkerEmploymentType.IsraeliEmployee;

  return (
    <PageLayout
      title={worker.name}
      description={EMPLOYMENT_TYPE_LABELS[worker.employmentType]}
      headerActions={<WorkerActions worker={worker} isOwner={isOwner} onChange={onChange} />}
    >
      <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm" data-testid="worker-facts">
        <Fact label="Status">
          {worker.active ? (
            <Badge variant="outline" className="border-transparent bg-green-100 text-green-900">
              Active
            </Badge>
          ) : (
            <Badge variant="outline">Ended {worker.endDate}</Badge>
          )}
        </Fact>
        <Fact label="Started">{worker.startDate}</Fact>
        {isIsraeli && (
          <>
            <Fact label="ID">{worker.nationalId ?? '—'}</Fact>
            <Fact label="Base salary">
              {formatIls(worker.terms?.baseSalary)}
              {worker.terms && worker.terms.jobPercentage !== 100
                ? ` (${formatPercent(worker.terms.jobPercentage)})`
                : ''}
            </Fact>
            <Fact label="Payslips">
              {worker.payslipConsent ? 'Digital (consented)' : 'No digital consent'}
            </Fact>
            {worker.controllingShareholder && <Fact label="Shareholder">Controlling</Fact>}
          </>
        )}
        {!isIsraeli && (
          <>
            <Fact label="Contract">{worker.deelContractId ?? '—'}</Fact>
            <Fact label="Currency">{worker.currency ?? '—'}</Fact>
          </>
        )}
        <Fact label="Self-service">
          {worker.hasLogin ? 'Signed in' : worker.invitationPending ? 'Invited' : 'Not invited'}
        </Fact>
      </div>

      {error && <PayrollErrorAlert error={error} subject="the worker" />}

      <Tabs
        value={tab}
        onValueChange={value =>
          setSearchParams(
            previous => {
              const next = new URLSearchParams(previous);
              if (value === WORKER_DEFAULT_TAB) {
                next.delete('tab');
              } else {
                next.set('tab', value);
              }
              return next;
            },
            { replace: true },
          )
        }
      >
        {tabs.length > 1 && (
          <TabsList>
            {tabs.map(value => (
              <TabsTrigger key={value} value={value}>
                {WORKER_TAB_LABELS[value]}
              </TabsTrigger>
            ))}
          </TabsList>
        )}
        <TabsContent value="profile">
          <ProfileTab worker={worker} canEdit={isOwner} onChange={onChange} />
        </TabsContent>
        {isIsraeli && (
          <>
            <TabsContent value="terms">
              <TermsTab
                workerId={worker.id}
                history={worker.termsHistory}
                canEdit={isOwner}
                onChange={onChange}
              />
            </TabsContent>
            <TabsContent value="funds">
              <FundsTab
                workerId={worker.id}
                history={worker.fundAccountsHistory}
                canEdit={isOwner}
                onChange={onChange}
              />
            </TabsContent>
            <TabsContent value="tax">
              <TaxProfileTab
                workerId={worker.id}
                profiles={worker.taxProfiles}
                canEdit={isOwner}
                onChange={onChange}
              />
            </TabsContent>
            <TabsContent value="inputs">
              <MonthInputsTab
                workerId={worker.id}
                inputs={worker.monthInputs}
                canEdit={isOwner}
                onChange={onChange}
              />
            </TabsContent>
            <TabsContent value="leave">
              <LeaveBalancesTab
                workerId={worker.id}
                startDate={worker.startDate}
                canEdit={isOwner}
              />
            </TabsContent>
            <TabsContent value="payslips">
              <PayslipsTab workerId={worker.id} />
            </TabsContent>
            <TabsContent value="pension">
              <PensionTab workerId={worker.id} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </PageLayout>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }): ReactElement {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-gray-500">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  );
}
