import { GraphQLError } from 'graphql';
import { isValidIsraeliId } from '@accounter/israeli-payroll-forms';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { FundsProvider } from '../providers/funds.provider.js';
import type { IGetAllFundsResult, SalariesModule } from '../types.js';

const fundOf = (fund: IGetAllFundsResult) => ({
  id: fund.id,
  name: fund.name,
  authorityCode: fund.otsar_id,
  managingCompanyNumber: fund.managing_company_id,
});

/** A registration number as it is stored: reports print it with spaces and dashes. */
const digits = (value: string) => value.replaceAll(/[\s-]/g, '');

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

export const fundsResolvers: SalariesModule.Resolvers = {
  Query: {
    allPensionFunds: async (_, __, { injector }) =>
      (await injector.get(FundsProvider).getAllPensionFunds()).map(fundOf),
    allTrainingFunds: async (_, __, { injector }) =>
      (await injector.get(FundsProvider).getAllTrainingFunds()).map(fundOf),
  },
  Mutation: {
    updateFundRegistration: async (_, { fundId, input }, { injector }) => {
      const authorityCode = digits(input.authorityCode);
      if (!/^(?=.*[1-9])\d{1,15}$/.test(authorityCode)) {
        throw badInput('The approval number of a fund has up to 15 digits');
      }
      const managingCompanyNumber = digits(input.managingCompanyNumber);
      if (!/^\d{9}$/.test(managingCompanyNumber) || !isValidIsraeliId(managingCompanyNumber)) {
        throw badInput(
          'The number of the managing company is not a valid company number: check for a missing or mistyped digit',
        );
      }
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const fund = await injector
        .get(FundsProvider)
        .updateFundRegistration({ fundId, ownerId, authorityCode, managingCompanyNumber });
      if (!fund) {
        throw new GraphQLError(`Fund ${fundId} was not found`, {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      return {
        __typename: fund.type === 'training_fund' ? 'TrainingFund' : 'PensionFund',
        ...fundOf(fund),
      };
    },
  },
};
