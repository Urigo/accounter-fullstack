import { useCallback, type ReactElement } from 'react';
import { format } from 'date-fns';
import { graphql } from 'react-relay';
import type { SalaryRecordInput } from '../../../gql/schema-types.js';
import { formatMonthYear } from '../../../helpers/dates.js';
import type { TimelessDateString } from '../../../helpers/index.js';
import { useUpdateSalaryRecord } from '../../../hooks/use-update-salary-record.js';
import { t } from '../../../i18n/index.js';
import type { EditSalaryRecordModalQuery } from '../../../relay/__generated__/EditSalaryRecordModalQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { FormPanel, FormPanelPlaceholder } from '../form-panel/index.js';
import { ModifySalaryRecord } from '../index.js';

const editSalaryRecordModalQuery = graphql`
  query EditSalaryRecordModalQuery($month: TimelessDate!, $employeeIDs: [UUID!]!) {
    salaryRecordsByDates(fromDate: $month, toDate: $month, employeeIDs: $employeeIDs) {
      month
      charge {
        id
      }
      directAmount {
        raw
      }
      baseAmount {
        raw
      }
      employee {
        id
        name
      }
      employer {
        id
        name
      }
      pensionFund {
        id
        name
      }
      pensionEmployeeAmount {
        raw
      }
      pensionEmployeePercentage
      pensionEmployerAmount {
        raw
      }
      pensionEmployerPercentage
      compensationsAmount {
        raw
      }
      compensationsPercentage
      trainingFund {
        id
        name
      }
      trainingFundEmployeeAmount {
        raw
      }
      trainingFundEmployeePercentage
      trainingFundEmployerAmount {
        raw
      }
      trainingFundEmployerPercentage
      socialSecurityEmployeeAmount {
        raw
      }
      socialSecurityEmployerAmount {
        raw
      }
      incomeTaxAmount {
        raw
      }
      healthInsuranceAmount {
        raw
      }
      globalAdditionalHoursAmount {
        raw
      }
      bonus {
        raw
      }
      gift {
        raw
      }
      travelAndSubsistence {
        raw
      }
      recovery {
        raw
      }
      notionalExpense {
        raw
      }
      vacationDays {
        accrued
        taken
        redeemed
        balance
      }
      vacationTakeout {
        raw
      }
      reserveDutyPay {
        raw
      }
      voluntaryDeductions {
        raw
      }
      jobPercentage
      hours
      hourlyRate {
        raw
      }
      workDays
      sicknessDays {
        accrued
        taken
        balance
      }
    }
  }
`;

interface Props {
  recordVariables?: {
    employeeId: string;
    month: string;
  };
  onDone: () => void;
}

export const EditSalaryRecordModal = ({ recordVariables, onDone }: Props): ReactElement | null => {
  return recordVariables ? (
    <EditSalaryRecordModalContent recordVariables={recordVariables} onDone={onDone} />
  ) : null;
};

export const EditSalaryRecordModalContent = ({
  recordVariables,
  onDone,
}: Omit<Props, 'recordVariables'> & {
  recordVariables: {
    employeeId: string;
    month: string;
  };
}): ReactElement => {
  const { updateSalaryRecord, fetching } = useUpdateSalaryRecord();
  const { data: salaryRecordData, fetching: fetchingSalaryRecord } =
    useFormQuery<EditSalaryRecordModalQuery>(editSalaryRecordModalQuery, {
      employeeIDs: [recordVariables.employeeId],
      month: format(new Date(recordVariables.month), 'yyyy-MM-dd') as TimelessDateString,
    });

  const salaryRecord = salaryRecordData?.salaryRecordsByDates?.[0];

  const doUpdate = useCallback(
    async (salaryRecord?: SalaryRecordInput) => {
      if (salaryRecord && !(await updateSalaryRecord({ salaryRecord }))) {
        // The hook has reported it: the form stays open with what was entered.
        return;
      }
      onDone();
    },
    [onDone, updateSalaryRecord],
  );

  const { employee, employer } = salaryRecord ?? {};

  const defaultValues: SalaryRecordInput | undefined =
    salaryRecord && employee && employer
      ? {
          baseSalary: salaryRecord?.baseAmount?.raw,
          bonus: salaryRecord?.bonus?.raw,
          chargeId: salaryRecord?.charge?.id,
          compensationsEmployerAmount: salaryRecord?.compensationsAmount?.raw,
          compensationsEmployerPercentage: salaryRecord?.compensationsPercentage,
          directPaymentAmount: salaryRecord?.directAmount?.raw,
          employer: employer.id,
          employeeId: employee.id,
          gift: salaryRecord?.gift?.raw,
          globalAdditionalHours: salaryRecord?.globalAdditionalHoursAmount?.raw,
          healthPaymentAmount: salaryRecord?.healthInsuranceAmount?.raw,
          hourlyRate: salaryRecord?.hourlyRate?.raw,
          hours: salaryRecord?.hours,
          jobPercentage: salaryRecord?.jobPercentage,
          month: salaryRecord?.month,
          pensionEmployeeAmount: salaryRecord?.pensionEmployeeAmount?.raw,
          pensionEmployeePercentage: salaryRecord?.pensionEmployeePercentage,
          pensionEmployerAmount: salaryRecord?.pensionEmployerAmount?.raw,
          pensionEmployerPercentage: salaryRecord?.pensionEmployerPercentage,
          pensionFundId: salaryRecord?.pensionFund?.id,
          recovery: salaryRecord?.recovery?.raw,
          sicknessDaysAccrued: salaryRecord?.sicknessDays?.accrued,
          sicknessDaysBalance: salaryRecord?.sicknessDays?.balance,
          sicknessDaysTaken: salaryRecord?.sicknessDays?.taken,
          socialSecurityAmountEmployee: salaryRecord?.socialSecurityEmployeeAmount?.raw,
          socialSecurityAmountEmployer: salaryRecord?.socialSecurityEmployerAmount?.raw,
          taxAmount: salaryRecord?.incomeTaxAmount?.raw,
          trainingFundEmployeeAmount: salaryRecord?.trainingFundEmployeeAmount?.raw,
          trainingFundEmployeePercentage: salaryRecord?.trainingFundEmployeePercentage,
          trainingFundEmployerAmount: salaryRecord?.trainingFundEmployerAmount?.raw,
          trainingFundEmployerPercentage: salaryRecord?.trainingFundEmployerPercentage,
          trainingFundId: salaryRecord?.trainingFund?.id,
          travelAndSubsistence: salaryRecord?.travelAndSubsistence?.raw,
          vacationDaysAccrued: salaryRecord?.vacationDays?.accrued,
          vacationDaysBalance: salaryRecord?.vacationDays?.balance,
          vacationDaysRedeemed: salaryRecord?.vacationDays?.redeemed,
          vacationDaysTaken: salaryRecord?.vacationDays?.taken,
          vacationTakeout: salaryRecord?.vacationTakeout?.raw,
          reserveDutyPay: salaryRecord?.reserveDutyPay?.raw,
          voluntaryDeductions: salaryRecord?.voluntaryDeductions?.raw,
          workDays: salaryRecord?.workDays,
          zkufot: salaryRecord?.notionalExpense?.raw,
        }
      : undefined;

  return (
    <FormPanel
      onClose={onDone}
      title={t('Edit Salary Record')}
      description={
        <>
          {employee && <bdi>{employee.name}</bdi>}
          <bdi>{formatMonthYear(new Date(recordVariables.month))}</bdi>
        </>
      }
    >
      {defaultValues ? (
        <ModifySalaryRecord
          isNewInsert={false}
          defaultValues={defaultValues}
          onDone={doUpdate}
          isModifying={fetching}
        />
      ) : (
        <FormPanelPlaceholder failed={!fetchingSalaryRecord} />
      )}
    </FormPanel>
  );
};
