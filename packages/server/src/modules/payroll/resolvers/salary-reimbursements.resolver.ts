import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import {
  calculateChargePayroll,
  reconcileChargePayroll,
} from '../helpers/charge-payroll.helper.js';
import { canReviewPayroll, forbidden } from '../helpers/payroll-access.helper.js';
import { narrowReimbursementSuggestions } from '../helpers/reimbursement-suggestions.helper.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import { SalaryReimbursementsProvider } from '../providers/salary-reimbursements.provider.js';
import type { PayrollModule } from '../types.js';
import { ownerOnly } from './workers.resolver.js';

const notFound = (what: string) =>
  new GraphQLError(`${what} not found`, { extensions: { code: 'NOT_FOUND' } });

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

async function localCurrency(injector: Injector) {
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  return defaultLocalCurrency;
}

async function employeeIdsOf(injector: Injector, ownerId: string) {
  const employees = await injector
    .get(EmployeesProvider)
    .getEmployeesByEmployerLoader.load(ownerId);
  return employees.map(({ business_id }) => business_id);
}

async function ownSalaryCharge(injector: Injector, ownerId: string, chargeId: string) {
  const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
  if (!charge || charge.owner_id !== ownerId) {
    throw notFound(`Charge ${chargeId}`);
  }
  if (charge.type !== 'PAYROLL') {
    throw badInput(`Charge ${chargeId} is not a salary charge`);
  }
  return charge;
}

const businessById = (injector: Injector, id: string) =>
  injector
    .get(BusinessesProvider)
    .getBusinessByIdLoader.load(id)
    .then(business => {
      if (!business) {
        throw notFound(`Business ${id}`);
      }
      return business;
    });

const chargeById = (injector: Injector, id: string) =>
  injector
    .get(ChargesProvider)
    .getChargeByIdLoader.load(id)
    .then(charge => {
      if (!charge) {
        throw notFound(`Charge ${id}`);
      }
      return charge;
    });

export const salaryReimbursementsResolvers: PayrollModule.Resolvers = {
  Mutation: {
    reimburseExpenseWithSalary: async (
      _,
      { salaryChargeId, employeeId, reimbursedChargeId, amount },
      { injector },
    ) => {
      const { ownerId } = await ownerOnly(injector);
      const salaryCharge = await ownSalaryCharge(injector, ownerId, salaryChargeId);
      const reimbursed = await injector
        .get(ChargesProvider)
        .getChargeByIdLoader.load(reimbursedChargeId);
      if (!reimbursed || reimbursed.owner_id !== ownerId) {
        throw notFound(`Charge ${reimbursedChargeId}`);
      }
      if (reimbursed.type === 'PAYROLL') {
        throw badInput('A salary charge cannot be refunded with a salary');
      }
      if (!(await employeeIdsOf(injector, ownerId)).includes(employeeId)) {
        throw badInput(`${employeeId} is not an employee of the business`);
      }

      let refund = amount ?? null;
      if (refund == null) {
        const open = await injector
          .get(SalaryReimbursementsProvider)
          .getOpenEmployeeExpenses(ownerId, [employeeId]);
        const existing = (
          await injector.get(SalaryReimbursementsProvider).getBySalaryChargeId(salaryChargeId)
        ).find(
          row => row.employee_id === employeeId && row.reimbursed_charge_id === reimbursedChargeId,
        );
        const owed = open.find(row => row.charge_id === reimbursedChargeId)?.open_amount ?? 0;
        refund = owed + Number(existing?.amount ?? 0);
        if (refund <= 0.005) {
          throw badInput(
            'The charge owes the employee nothing in its ledger: give the amount refunded',
          );
        }
      }
      if (!Number.isFinite(refund) || refund <= 0) {
        throw badInput('The refund must be positive');
      }

      await injector.get(SalaryReimbursementsProvider).upsert({
        ownerId,
        salaryChargeId,
        employeeId,
        reimbursedChargeId,
        amount: Math.round(refund * 100) / 100,
      });
      await degradeChargesAccountantApproval(injector, [salaryChargeId]);
      return salaryCharge;
    },
    removeSalaryReimbursement: async (_, { id }, { injector }) => {
      const { ownerId } = await ownerOnly(injector);
      const removed = await injector.get(SalaryReimbursementsProvider).delete(id);
      if (!removed || removed.owner_id !== ownerId) {
        throw notFound(`Salary reimbursement ${id}`);
      }
      await degradeChargesAccountantApproval(injector, [removed.salary_charge_id]);
      return ownSalaryCharge(injector, ownerId, removed.salary_charge_id);
    },
  },
  SalaryCharge: {
    reimbursements: async (charge, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      if (!canReviewPayroll(caller)) {
        throw forbidden('Only the business owner or its accountant can see payroll');
      }
      return injector.get(SalaryReimbursementsProvider).getBySalaryChargeId(charge.id);
    },
    reimbursementSuggestions: async (charge, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      if (!canReviewPayroll(caller)) {
        throw forbidden('Only the business owner or its accountant can see payroll');
      }
      const employeeIds = await employeeIdsOf(injector, charge.owner_id);
      const [candidates, salaryRows] = await Promise.all([
        injector
          .get(SalaryReimbursementsProvider)
          .getOpenEmployeeExpenses(charge.owner_id, employeeIds),
        injector.get(SalariesProvider).getSalaryRecordsByChargeIdLoader.load(charge.id),
      ]);
      if (!candidates.length) {
        return [];
      }
      // what the charge paid beyond the nets: against its records, or, without records, against
      // the payroll its month calculates to
      const employees = new Set(employeeIds);
      if (salaryRows.length) {
        const reconciliation = await reconcileChargePayroll(injector, charge);
        return narrowReimbursementSuggestions({
          candidates,
          lines: reconciliation.lines,
          employeeIds: employees,
          salaryMonth: salaryRows[0].month.slice(0, 7),
        });
      }
      const calculated = await calculateChargePayroll(injector, charge);
      return narrowReimbursementSuggestions({
        candidates,
        lines: calculated.reconciliation?.lines ?? null,
        employeeIds: employees,
        salaryMonth: calculated.month,
      });
    },
  },
  SalaryReimbursement: {
    id: row => row.id,
    employee: (row, _, { injector }) => businessById(injector, row.employee_id),
    reimbursedCharge: (row, _, { injector }) => chargeById(injector, row.reimbursed_charge_id),
    amount: async (row, _, { injector }) =>
      formatFinancialAmount(row.amount, await localCurrency(injector)),
  },
  SalaryReimbursementSuggestion: {
    employee: (row, _, { injector }) => businessById(injector, row.employee_id!),
    charge: (row, _, { injector }) => chargeById(injector, row.charge_id!),
    owed: async (row, _, { injector }) =>
      formatFinancialAmount(row.open_amount, await localCurrency(injector)),
  },
};
