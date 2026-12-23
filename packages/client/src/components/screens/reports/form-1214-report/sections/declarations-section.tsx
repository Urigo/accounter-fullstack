import type { ReactElement } from 'react';
import { Form1214DeclarationsSectionFragmentDoc } from '../../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../../gql/index.js';
import { t } from '../../../../../i18n/index.js';
import { Form1214DeclarationsEditor } from '../declarations-editor.js';
import { useForm1214Report } from '../report-context.js';
import { Section } from './section-layout.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form1214DeclarationsSection on Report1214 {
    id
    profile {
      id
      declarations {
        hasTaxPlanningAction
        hadRelatedPartyTransactions
        controlsBodyOfPersons
        holdsRightsInBodyOfPersons
        appliesAccountingStandards
        directorsReceivedOpinion
        tookReportablePosition
        reportablePositions
        form6111Obligation
        financialStatementsAttached
        familyCompany {
          representativeFileNumber
        }
        isHouseCompany
        form1343Attached
        form1344Attached
        claimsCapitalInvestmentLawBenefits
        preferredEnterprise
        beneficiaryEnterprise {
          noticeDate
        }
        dividendDistributed
        specialYear {
          balanceSheetDate
        }
        foreignInvestors
        consolidatedReport
        partnerInPartnership
        isKibbutz
        requestsAdvancePayments
        hasBuildingIncome
        isTrustBeneficiary
        nonDeductibleSalaryExpenses
        fewMembersCompany62A
        partOfMultinationalGroup
        noBankAccount
        undistributedProfitsSection6Applies
        hasCapitalGainsAppendix
      }
    }
  }
`;

type Props = {
  data: FragmentType<typeof Form1214DeclarationsSectionFragmentDoc>;
};

/** The declarations of record 1000: the required yes/no answers and the optional ones. */
export function Form1214DeclarationsSection({ data }: Props): ReactElement {
  const { declarations } = getFragmentData(Form1214DeclarationsSectionFragmentDoc, data).profile;
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="declarations" title={t('Declarations')}>
      <Form1214DeclarationsEditor key={year} declarations={declarations} />
    </Section>
  );
}
