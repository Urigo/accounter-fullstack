import { useCallback, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import type { SalaryRecordInput } from '../../../gql/schema-types.js';
import { useInsertSalaryRecord } from '../../../hooks/use-insert-salary-record.js';
import { t } from '../../../i18n/index.js';
import { FormPanel } from '../form-panel/index.js';
import { ModifySalaryRecord } from '../index.js';

interface Props {
  insertSalaryRecordParams: { month?: string };
  setInsertSalaryRecord: Dispatch<SetStateAction<{ month?: string } | undefined>>;
}

export const InsertSalaryRecordModal = ({
  insertSalaryRecordParams,
  setInsertSalaryRecord,
}: Props): ReactElement => {
  const { insertSalaryRecord, fetching } = useInsertSalaryRecord();

  const doUpdate = useCallback(
    async (salaryRecord?: SalaryRecordInput) => {
      if (salaryRecord && !(await insertSalaryRecord({ salaryRecords: [salaryRecord] }))) {
        // The hook has reported it: the form stays open with what was entered.
        return;
      }
      setInsertSalaryRecord(undefined);
    },
    [setInsertSalaryRecord, insertSalaryRecord],
  );

  return (
    <FormPanel onClose={() => setInsertSalaryRecord(undefined)} title={t('Add salary record')}>
      <ModifySalaryRecord
        isNewInsert
        onDone={doUpdate}
        isModifying={fetching}
        month={insertSalaryRecordParams.month}
      />
    </FormPanel>
  );
};
