import { withScraperUploadErrors } from '../helpers/upload-error.helper.js';
import { PoalimSecurityBalancesProvider } from '../providers/poalim-security-balances.provider.js';
import type { ScraperIngestionModule } from '../types.js';

export const poalimSecurityBalancesResolvers: ScraperIngestionModule.Resolvers = {
  Mutation: {
    uploadPoalimSecurityBalances: (_, { accounts }, { injector }) =>
      withScraperUploadErrors('uploadPoalimSecurityBalances', () =>
        injector.get(PoalimSecurityBalancesProvider).uploadPoalimSecurityBalances(accounts),
      ),
  },
};
