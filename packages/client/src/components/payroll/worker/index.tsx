import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useParams, useSearchParams } from 'react-router';
import { WorkerEmploymentType } from '../../../gql/schema-types.js';
import {
  EMPLOYMENT_TYPE_LABELS,
  formatIls,
  formatPercent,
  monthInputsFrom,
} from '../../../helpers/payroll.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { t, tc } from '../../../i18n/index.js';
import type { WorkerQuery } from '../../../relay/__generated__/WorkerQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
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

const workerQuery = graphql`
  query WorkerQuery($id: UUID!, $inputsFrom: String) {
    worker(id: $id) {
      id
      name
      employmentType
      nationalId
      controllingShareholder
      startDate
      endDate
      active
      deelContractId
      currency
      hasLogin
      invitationPending
      payslipConsent {
        consentedAt
      }
      terms {
        id
        baseSalary
        jobPercentage
      }
      ...WorkerActions_worker
      ...ProfileTab_worker
      ...TermsTab_worker
      ...FundsTab_worker
      ...TaxProfileTab_worker
      ...MonthInputsTab_worker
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

export function WorkerScreen(): ReactElement {
  return (
    <RelayProvider>
      <WorkerDetails />
    </RelayProvider>
  );
}

function WorkerDetails(): ReactElement {
  const { workerId = '' } = useParams<{ workerId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isOwner } = usePayrollRole();
  const [{ data, fetching, error }, onChange] = useSectionQuery<WorkerQuery>(
    workerQuery,
    { id: workerId, inputsFrom: monthInputsFrom() },
    { quiet: true },
  );

  const worker = data?.worker;
  if (!worker) {
    return (
      <PageLayout title={t('Worker')}>
        {fetching ? (
          <div className="flex justify-center">
            <AccounterBarSpinner />
          </div>
        ) : error ? (
          <PayrollErrorAlert error={error} subject={t('the worker')} />
        ) : (
          <p className="text-gray-500">{t('No such worker.')}</p>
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
        <Fact label={t('Status')}>
          {worker.active ? (
            <Badge variant="outline" className="border-transparent bg-green-100 text-green-900">
              {t('Active')}
            </Badge>
          ) : (
            <Badge variant="outline">{t('Ended {date}', { date: worker.endDate ?? '' })}</Badge>
          )}
        </Fact>
        <Fact label={t('Started')}>{worker.startDate}</Fact>
        {isIsraeli && (
          <>
            <Fact label={tc('national', 'ID')}>{worker.nationalId ?? '—'}</Fact>
            <Fact label={t('Base salary')}>
              <bdi dir="ltr">{formatIls(worker.terms?.baseSalary)}</bdi>
              {worker.terms && worker.terms.jobPercentage !== 100
                ? ` (${formatPercent(worker.terms.jobPercentage)})`
                : ''}
            </Fact>
            <Fact label={t('Payslips')}>
              {worker.payslipConsent ? t('Digital (consented)') : t('No digital consent')}
            </Fact>
            {worker.controllingShareholder && (
              <Fact label={t('Shareholder')}>{t('Controlling')}</Fact>
            )}
          </>
        )}
        {!isIsraeli && (
          <>
            <Fact label={t('Contract')}>{worker.deelContractId ?? '—'}</Fact>
            <Fact label={t('Currency')}>{worker.currency ?? '—'}</Fact>
          </>
        )}
        <Fact label={t('Self-service')}>
          {worker.hasLogin
            ? t('Signed in')
            : worker.invitationPending
              ? t('Invited')
              : t('Not invited')}
        </Fact>
      </div>

      {error && <PayrollErrorAlert error={error} subject={t('the worker')} />}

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
              <TermsTab worker={worker} canEdit={isOwner} onChange={onChange} />
            </TabsContent>
            <TabsContent value="funds">
              <FundsTab worker={worker} canEdit={isOwner} onChange={onChange} />
            </TabsContent>
            <TabsContent value="tax">
              <TaxProfileTab worker={worker} canEdit={isOwner} onChange={onChange} />
            </TabsContent>
            <TabsContent value="inputs">
              <MonthInputsTab worker={worker} canEdit={isOwner} onChange={onChange} />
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
