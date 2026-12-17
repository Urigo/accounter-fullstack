import type { Resolvers } from '../../../__generated__/types.js';
import { nodeTypeName } from '../../charges/helpers/node.helper.js';

/**
 * The type of an object `Query.node` returned: a charge's type, or a business or tax category. It
 * lives here because a module may only resolve the types its own schema declares, and `Node` is
 * declared in this one; the lookup itself is with `Query.node`, in the charges module.
 */
export const nodeResolvers: Pick<Resolvers, 'Node'> = {
  Node: {
    __resolveType: (object, { injector }) => nodeTypeName(object, injector),
  },
};
