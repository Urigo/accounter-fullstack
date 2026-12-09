import type { document_status } from './__generated__/issued-documents.types.js';

export type { NumberOrString, currency, document_type } from './__generated__/documents.types.js';
export type * from './__generated__/documents.types.js';
// both generated files declare `stringArray` (string[]): name the one this module exports
export type { stringArray } from './__generated__/documents.types.js';
export type * from './__generated__/issued-documents.types.js';
export type * from './__generated__/types.js';

export type IssuedDocumentInfoProto = {
  externalId: string;
  status: document_status;
  linkedDocumentIds?: string[];
} | null;
