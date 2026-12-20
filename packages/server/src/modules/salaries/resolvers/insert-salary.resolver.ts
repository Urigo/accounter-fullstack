import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { manualSalaryRecordToInsert } from '../helpers/salary-record-input.helper.js';
import { SalariesProvider } from '../providers/salaries.provider.js';
import type { SalariesModule } from '../types.js';

export const insertSalaryRecords: SalariesModule.MutationResolvers['insertSalaryRecords'] = async (
  _,
  params,
  { injector },
) => {
  try {
    const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    const salaryRecords = params.salaryRecords.map(salaryRecord =>
      manualSalaryRecordToInsert(salaryRecord, ownerId, { normalizeMonth: true }),
    );
    const res = await injector.get(SalariesProvider).insertSalaryRecords({ salaryRecords });
    if (res.length !== salaryRecords.length) {
      throw new Error(`Failed to insert salary records`);
    }
    return {
      salaryRecords: res,
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message:
        (e as Error)?.message ??
        (e as { errors: Error[] })?.errors.map(e => e.message).toString() ??
        'Unknown error',
    };
  }
};
