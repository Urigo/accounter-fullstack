import type { ContractBillingStatus } from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { IGetAllOpenContractsResult } from '../contracts/types.js';
import type {
  document_status,
  IGetIssuedDocumentsByClientIdsResult,
} from './__generated__/issued-documents.types.js';

export type { NumberOrString, currency, document_type } from './__generated__/documents.types.js';
export type * from './__generated__/document-issue-attempts.types.js';
export type * from './__generated__/documents.types.js';
export type * from './__generated__/files.types.js';
// both generated files declare `stringArray` (string[]): name the one this module exports
export type { stringArray } from './__generated__/documents.types.js';
export type * from './__generated__/issued-documents.types.js';
export type * from './__generated__/types.js';

export type IssuedDocumentInfoProto = {
  externalId: string;
  status: document_status;
  linkedDocumentIds?: string[];
} | null;

/** One contract in a month's billing. */
export type ContractBillingProto = {
  contract: IGetAllOpenContractsResult;
  /** The first day of the month billed */
  issueMonth: TimelessDateString;
  status: ContractBillingStatus;
  documents: IGetIssuedDocumentsByClientIdsResult[];
};

export type ContractsBillingProto = {
  ownerId: string;
  /** The first day of the month billed */
  issueMonth: TimelessDateString;
  contracts: ContractBillingProto[];
};
