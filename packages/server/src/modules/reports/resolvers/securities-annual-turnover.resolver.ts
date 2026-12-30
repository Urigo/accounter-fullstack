import { GraphQLError } from 'graphql';
import { formatFinancialIntAmount } from '../../../shared/helpers/amount.js';
import { currentTenantYear } from '../../../shared/helpers/tenant-timezone.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import {
  collectSecuritiesAnnualTurnover,
  tradabilityIssues,
} from '../helpers/securities-annual-turnover.helper.js';
import type { ReportsModule } from '../types.js';

const MIN_YEAR = 2000;

export const securitiesAnnualTurnoverResolvers: ReportsModule.Resolvers = {
  Query: {
    securitiesAnnualTurnover: async (_, { year, businessId }, { injector }) => {
      if (!Number.isInteger(year) || year < MIN_YEAR || year > currentTenantYear()) {
        throw new GraphQLError(`Invalid year: ${year}`, { extensions: { code: 'BAD_USER_INPUT' } });
      }

      // A requested business must be within the read scope; default to the request's own
      let ownerId: string;
      if (businessId) {
        await injector.get(ScopeProvider).getReadScope([businessId]);
        ownerId = businessId;
      } else {
        ({ ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext());
      }
      const localCurrency = await injector
        .get(ScopeProvider)
        .getBusinessPreference(ownerId, 'defaultLocalCurrency');
      if (!localCurrency) {
        throw new GraphQLError(`No admin context is set for business ${ownerId}`);
      }

      const turnover = await collectSecuritiesAnnualTurnover(injector, {
        ownerId,
        year,
        localCurrency,
      });
      const id = `securities-annual-turnover:${ownerId}:${year}`;
      const int = (amount: number) => formatFinancialIntAmount(amount, localCurrency);

      return {
        id,
        year,
        firstHalf: int(turnover.firstHalf),
        secondHalf: int(turnover.secondHalf),
        total: int(turnover.total),
        saleCommissions: turnover.saleCommissions == null ? null : int(turnover.saleCommissions),
        saleCount: turnover.saleCount,
        issues: [...turnover.issues, ...tradabilityIssues(turnover)].map((issue, index) => ({
          id: `${id}:issue:${index}`,
          message: issue.message,
          executionId: issue.executionId ?? null,
          chargeId: null,
          missingTaxCategory: null,
        })),
      };
    },
  },
};
