import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { t } from '../../../i18n/index.js';
import type { ExpenseSettingsQuery } from '../../../relay/__generated__/ExpenseSettingsQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { PeopleCard } from './people-card.js';
import { SetUpCard } from './set-up-card.js';
import { TripTaxCategoryCard } from './trip-tax-category-card.js';
import { TypesCard } from './types-card.js';

const expenseSettingsQuery = graphql`
  query ExpenseSettingsQuery {
    employeeExpenseTypes {
      id
      name
      scope
      tripCategory
      needsReceipt
      isActive
      taxCategory {
        id
        name
      }
    }
    expenseEmployees {
      id
      name
      email
      hasLogin
      invitationPending
      managerId
    }
    adminContext {
      id
      businessTripTaxCategory {
        id
        name
        sortCode {
          id
          key
        }
      }
    }
    netSuiteSettings {
      id
      expenseCategories {
        id
        name
        description
        isInactive
      }
      expenseMappings {
        id
        categoryId
      }
    }
  }
`;

function ExpenseSettingsScreen(): ReactElement {
  const { isOwner } = usePayrollRole();
  const [{ data, fetching, error }, refresh] = useSectionQuery<ExpenseSettingsQuery>(
    expenseSettingsQuery,
    {},
    { quiet: true },
  );
  const reload = () => void refresh();

  const netSuite = data?.netSuiteSettings;
  const mapped = new Set(netSuite?.expenseMappings.map(({ categoryId }) => categoryId));
  const netSuiteCategories = (netSuite?.expenseCategories ?? []).filter(
    ({ id, isInactive }) => !isInactive && !mapped.has(id),
  );

  return (
    <PageLayout
      title={t('Settings of employee expenses')}
      description={t(
        'What employees can send in, who approves it, and where it goes in the books.',
      )}
    >
      <LoadErrorAlert error={error} title={t('Could not load the settings')} />
      {fetching && !data && (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      )}
      {data && data.employeeExpenseTypes.length === 0 && (
        <SetUpCard netSuiteCategories={netSuiteCategories} onDone={reload} />
      )}
      {data && data.employeeExpenseTypes.length > 0 && (
        <>
          <PeopleCard people={data.expenseEmployees} isOwner={isOwner} onChange={reload} />
          <TypesCard
            types={data.employeeExpenseTypes}
            netSuiteCategories={netSuiteCategories}
            onChange={reload}
          />
          <TripTaxCategoryCard
            category={data.adminContext.businessTripTaxCategory}
            isOwner={isOwner}
            onChange={reload}
          />
        </>
      )}
    </PageLayout>
  );
}

/** Setting employee expenses up, for the owner and the bookkeeper of the business. */
export function ExpenseSettings(): ReactElement {
  return (
    <RelayProvider>
      <ExpenseSettingsScreen />
    </RelayProvider>
  );
}
