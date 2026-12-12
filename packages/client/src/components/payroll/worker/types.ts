import type { PayrollWorkerQuery } from '../../../gql/graphql.js';

export type WorkerDetails = NonNullable<PayrollWorkerQuery['worker']>;
export type TermsVersion = WorkerDetails['termsHistory'][number];
export type FundAccountVersion = WorkerDetails['fundAccountsHistory'][number];
export type TaxProfileVersion = WorkerDetails['taxProfiles'][number];
export type MonthInputs = WorkerDetails['monthInputs'][number];
