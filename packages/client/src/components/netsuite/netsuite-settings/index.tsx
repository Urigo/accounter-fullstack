import { useContext, useState, type ReactElement, type ReactNode } from 'react';
import { CircleCheck, Pencil, RefreshCw, TriangleAlert } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { MasavTextEncoding, NetSuitePayIn, NetSuiteSetupStep } from '../../../gql/schema-types.js';
import { useRefreshNetSuiteLists } from '../../../hooks/use-netsuite-settings.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import type {
  NetsuiteSettingsQuery,
  NetsuiteSettingsQuery$data,
} from '../../../relay/__generated__/NetsuiteSettingsQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Spinner } from '../../ui/spinner.js';
import { NotConnected } from '../not-connected.js';
import { BookingPanel, dueRuleText, TARGET_LABELS } from './booking-panel.js';
import { EmployeesCard } from './employees-card.js';
import { GroupCompaniesCard } from './group-companies-card.js';
import { MappingsCard } from './mappings-card.js';
import { PaymentsPanel, TEXT_ENCODING_LABELS } from './payments-panel.js';
import { accountLabel, chosenFormId, taxCodeLabel, toBookingValues } from './settings-model.js';

const netsuiteSettingsQuery = graphql`
  query NetsuiteSettingsQuery {
    netSuiteSettings {
      id
      accountId
      expenseTarget
      subsidiaryId
      employeePayableAccountId
      expenseReportFormId
      journalFormId
      paymentFormId
      tripTaxCodeId
      localTaxCodeId
      approveOnSend
      dueRule
      dueValue
      payIn
      rateMarkup
      excessAccountId
      paymentAccountId
      vendorPayableAccountId
      masavInstitutionCode
      masavSenderCode
      masavTextEncoding
      listsRefreshedAt
      subsidiaries {
        id
        name
      }
      accounts {
        id
        number
        name
        type
        subsidiaryIds
        isInactive
      }
      expenseCategories {
        id
        name
        accountId
        isInactive
      }
      taxCodes {
        id
        name
        rate
        subsidiaryIds
        isInactive
      }
      forms {
        id
        name
        recordType
        isDefault
      }
      expenseMappings {
        id
        type {
          id
          name
          scope
          isActive
        }
        categoryId
        accountId
        tripTaxCodeId
        localTaxCodeId
      }
      groupCompanies {
        id
        name
        receivableAccountId
        payableAccountId
      }
      missing
    }
    netSuiteEmployees {
      id
      name
      email
      subsidiaryId
      isInactive
      employee {
        id
        name
      }
    }
    expenseEmployees {
      id
      name
    }
  }
`;

type Settings = NonNullable<NetsuiteSettingsQuery$data['netSuiteSettings']>;

/** What each step asks for, in the order of the server's list */
const STEP_TEXTS: Record<NetSuiteSetupStep, string> = {
  [NetSuiteSetupStep.Lists]: t('Read the lists of NetSuite: accounts, categories and employees'),
  [NetSuiteSetupStep.EmployeePayableAccount]: t('Choose the account that owes employees'),
  [NetSuiteSetupStep.ExpenseTypes]: t('Add the types of expenses that employees choose from'),
  [NetSuiteSetupStep.ExpenseMappings]: t('Choose where each type of expense goes in NetSuite'),
  [NetSuiteSetupStep.Employees]: t('Link the employees'),
};

function NetSuiteSettingsScreen(): ReactElement {
  const { userContext } = useContext(UserContext);
  const localCurrency = userContext?.context.defaultLocalCurrency ?? '';
  const [edited, setEdited] = useState<'booking' | 'payments' | null>(null);
  const [{ data, fetching, error }, refresh] = useSectionQuery<NetsuiteSettingsQuery>(
    netsuiteSettingsQuery,
    {},
    { quiet: true },
  );
  const { fetching: refreshing, refreshNetSuiteLists } = useRefreshNetSuiteLists();
  const settings = data?.netSuiteSettings;
  const reload = () => void refresh();

  async function readLists(): Promise<void> {
    if (await refreshNetSuiteLists()) {
      reload();
    }
  }

  return (
    <PageLayout
      title={t('NetSuite Settings')}
      description={
        settings
          ? settings.listsRefreshedAt
            ? t('Account {accountId}. Its lists were read on {time}.', {
                accountId: settings.accountId,
                time: new Date(settings.listsRefreshedAt).toLocaleString(numericDateLocale, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                }),
              })
            : t('Account {accountId}', { accountId: settings.accountId })
          : undefined
      }
      headerActions={
        settings && (
          <Button
            variant={settings.listsRefreshedAt ? 'outline' : 'default'}
            disabled={refreshing}
            onClick={() => void readLists()}
          >
            {refreshing ? <Spinner /> : <RefreshCw className="size-4" />}
            {settings.listsRefreshedAt ? t('Read the lists again') : t('Read the lists')}
          </Button>
        )
      }
    >
      <LoadErrorAlert error={error} title={t('Could not load the settings')} />
      {fetching && !data && (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      )}
      {data && !settings && <NotConnected />}
      {data && settings && (
        <>
          <Steps missing={settings.missing} />
          {settings.listsRefreshedAt && (
            <>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <BookingCard
                  settings={settings}
                  localCurrency={localCurrency}
                  onEdit={() => setEdited('booking')}
                />
                <PaymentsCard settings={settings} onEdit={() => setEdited('payments')} />
              </div>
              <MappingsCard
                mappings={settings.expenseMappings}
                target={settings.expenseTarget}
                categories={settings.expenseCategories}
                accounts={settings.accounts}
                taxCodes={settings.taxCodes}
                subsidiaryId={settings.subsidiaryId ?? null}
                generalTaxCodes={{
                  trip: settings.tripTaxCodeId ?? null,
                  local: settings.localTaxCodeId ?? null,
                }}
                onChange={reload}
              />
              {settings.groupCompanies.length > 0 && (
                <GroupCompaniesCard
                  companies={settings.groupCompanies}
                  accounts={settings.accounts}
                  subsidiaryId={settings.subsidiaryId ?? null}
                  onChange={reload}
                />
              )}
              <EmployeesCard
                employees={data.netSuiteEmployees}
                people={data.expenseEmployees}
                subsidiaryId={settings.subsidiaryId ?? null}
                onChange={reload}
              />
            </>
          )}
        </>
      )}
      {settings && edited === 'booking' && (
        <BookingPanel
          values={toBookingValues(settings)}
          accounts={settings.accounts}
          taxCodes={settings.taxCodes}
          forms={settings.forms}
          subsidiaries={settings.subsidiaries}
          localCurrency={localCurrency}
          onClose={() => setEdited(null)}
          onSaved={reload}
        />
      )}
      {settings && edited === 'payments' && (
        <PaymentsPanel
          values={{
            paymentAccountId: settings.paymentAccountId ?? null,
            vendorPayableAccountId: settings.vendorPayableAccountId ?? null,
            paymentFormId: chosenFormId(settings.forms, settings.paymentFormId),
            masavInstitutionCode: settings.masavInstitutionCode ?? '',
            masavSenderCode: settings.masavSenderCode ?? '',
            masavTextEncoding: settings.masavTextEncoding ?? MasavTextEncoding.Masav_7Bit,
          }}
          accounts={settings.accounts}
          forms={settings.forms}
          subsidiaryId={settings.subsidiaryId ?? null}
          onClose={() => setEdited(null)}
          onSaved={reload}
        />
      )}
    </PageLayout>
  );
}

/** What is still to be done, or that nothing is. */
function Steps({ missing }: { missing: readonly NetSuiteSetupStep[] }): ReactElement {
  if (missing.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-green-800">
        <CircleCheck className="size-4" />
        {t('Everything is ready: approved expenses can go to NetSuite.')}
      </p>
    );
  }
  return (
    <Card className="border-amber-300 bg-amber-50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TriangleAlert className="size-4 text-amber-700" />
          {t('Before expenses can go to NetSuite')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-1 ps-5 text-sm">
          {missing.map(step => (
            <li key={step}>
              {step === NetSuiteSetupStep.ExpenseTypes ? (
                <Link to={ROUTES.EXPENSES.SETTINGS} className="text-blue-700 hover:underline">
                  {STEP_TEXTS[step]}
                </Link>
              ) : (
                STEP_TEXTS[step]
              )}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function BookingCard({
  settings,
  localCurrency,
  onEdit,
}: {
  settings: Settings;
  localCurrency: string;
  onEdit: () => void;
}): ReactElement {
  const accountOf = accountNames(settings);
  const taxCodeOf = (id: string | null | undefined) => {
    const taxCode = id && settings.taxCodes.find(code => code.id === id);
    return taxCode ? taxCodeLabel(taxCode) : t('None');
  };
  const subsidiary = settings.subsidiaries.find(({ id }) => id === settings.subsidiaryId);

  return (
    <SettingsCard
      title={t('How expenses go to NetSuite')}
      description={t('What an approved expense becomes, and when it is paid back.')}
      onEdit={onEdit}
    >
      <Fact label={t('Approved expenses become')}>{TARGET_LABELS[settings.expenseTarget]}</Fact>
      <Fact label={t('Subsidiary')}>{subsidiary?.name ?? t('The one of each employee')}</Fact>
      <Fact label={t('Account that owes employees')}>
        {accountOf(settings.employeePayableAccountId) ?? t("NetSuite's own choice")}
      </Fact>
      <Fact label={t('Account of excess expenses')}>
        {accountOf(settings.excessAccountId) ?? t('Nothing is moved')}
      </Fact>
      <Fact label={t('Tax code of trips')}>{taxCodeOf(settings.tripTaxCodeId)}</Fact>
      <Fact label={t('Tax code of office expenses')}>{taxCodeOf(settings.localTaxCodeId)}</Fact>
      <Fact label={t('Approval')}>
        {settings.approveOnSend
          ? t('In Accounter, then straight into the books')
          : t('In Accounter, and once more in NetSuite')}
      </Fact>
      <Fact label={t('Due')}>{dueRuleText(settings.dueRule, settings.dueValue)}</Fact>
      <Fact label={t('Currency')}>
        {settings.payIn === NetSuitePayIn.Local
          ? t('Everything in {currency}', { currency: localCurrency })
          : t('What they spent, a record for each currency')}
      </Fact>
      <Fact label={t('Exchange rate')}>
        {settings.rateMarkup === 0 ? (
          t('The representative rate')
        ) : (
          <bdi>{t('The representative rate and {percent}%', { percent: settings.rateMarkup })}</bdi>
        )}
      </Fact>
    </SettingsCard>
  );
}

function PaymentsCard({
  settings,
  onEdit,
}: {
  settings: Settings;
  onEdit: () => void;
}): ReactElement {
  const accountOf = accountNames(settings);
  return (
    <SettingsCard
      title={t('Payments')}
      description={t('What bills and expenses are paid from.')}
      onEdit={onEdit}
    >
      <Fact label={t('Pay from')}>{accountOf(settings.paymentAccountId) ?? t('Not chosen')}</Fact>
      <Fact label={t('Account that owes vendors')}>
        {accountOf(settings.vendorPayableAccountId) ?? t('All of them')}
      </Fact>
      <Fact label={t('MASAV institution code')}>
        <bdi>{settings.masavInstitutionCode ?? t('Not written')}</bdi>
      </Fact>
      <Fact label={t('MASAV sender code')}>
        <bdi>{settings.masavSenderCode ?? t('Not written')}</bdi>
      </Fact>
      <Fact label={t('MASAV file encoding')}>
        <bdi>
          {TEXT_ENCODING_LABELS[settings.masavTextEncoding ?? MasavTextEncoding.Masav_7Bit]}
        </bdi>
      </Fact>
    </SettingsCard>
  );
}

function accountNames(settings: Settings): (id: string | null | undefined) => string | null {
  return id => {
    const account = id && settings.accounts.find(item => item.id === id);
    return account ? accountLabel(account) : null;
  };
}

function SettingsCard({
  title,
  description,
  onEdit,
  children,
}: {
  title: string;
  description: string;
  onEdit: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <Button variant="outline" onClick={onEdit}>
            <Pencil className="size-4" />
            {t('Change')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">{children}</dl>
      </CardContent>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-hc-fg-2">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/** How the business works with its NetSuite account, for the owner and the bookkeeper. */
export function NetSuiteSettings(): ReactElement {
  return (
    <RelayProvider>
      <NetSuiteSettingsScreen />
    </RelayProvider>
  );
}
