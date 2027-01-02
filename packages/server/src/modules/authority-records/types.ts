export type * from './__generated__/types.js';
export type * from './__generated__/authority-records.types.js';
export type * from './__generated__/company-registry-sync.types.js';

// The parents the resolvers of this module pass along (see `mappers` in the root codegen.ts).
export type { AuthorityViewDefinition } from './helpers/views.helper.js';
export type {
  Difference as AuthorityDifferenceProto,
  StoredResolution as AuthorityResolutionProto,
} from './helpers/differences.helper.js';
export type {
  AuthorityAccountRecord,
  AuthoritySnapshotRecord,
} from './providers/authority-records.provider.js';
