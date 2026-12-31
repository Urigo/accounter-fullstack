import { createModule } from 'graphql-modules';
import { BalanceCancellationProvider } from './providers/balance-cancellation.provider.js';
import { LedgerRecordsLockProvider } from './providers/ledger-records-lock.provider.js';
import { LedgerYearEndBalancesProvider } from './providers/ledger-year-end-balances.provider.js';
import { LedgerProvider } from './providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from './providers/unbalanced-businesses.provider.js';
import { ledgerResolvers } from './resolvers/ledger.resolver.js';
import { vacationReserveResolvers } from './resolvers/vacation-reserve.resolver.js';
import ledger from './typeDefs/ledger.graphql.js';
import vacationReserve from './typeDefs/vacation-reserve.graphql.js';

const __dirname = import.meta.dirname;

export const ledgerModule = createModule({
  id: 'ledger',
  dirname: __dirname,
  typeDefs: [ledger, vacationReserve],
  resolvers: [ledgerResolvers, vacationReserveResolvers],
  providers: () => [
    LedgerProvider,
    LedgerRecordsLockProvider,
    LedgerYearEndBalancesProvider,
    UnbalancedBusinessesProvider,
    BalanceCancellationProvider,
  ],
});

export * as LedgerTypes from './types.js';
