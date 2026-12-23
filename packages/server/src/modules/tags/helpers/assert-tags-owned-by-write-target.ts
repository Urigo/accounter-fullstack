import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TagsProvider } from '../providers/tags.provider.js';

/**
 * Check that every tag id exists and belongs to the request's single write-target business before
 * a mutation links the tags to a charge.
 *
 * Existence alone is not enough: RLS lets a request READ every business in its scope, but WRITES
 * only to its single write-target business, and `charge_tags.tag_id` is a bare foreign key. So a
 * tag of another in-scope business would load fine and then be linked to this business's charge.
 *
 * Returns the de-duplicated ids, preserving first-occurrence order.
 */
export async function assertTagsOwnedByWriteTarget(
  injector: Injector,
  tagIds: readonly string[],
  targetDescription = 'the write target',
): Promise<string[]> {
  const uniqueTagIds = [...new Set(tagIds)];
  if (uniqueTagIds.length === 0) {
    return [];
  }

  const [tags, { ownerId }] = await Promise.all([
    injector.get(TagsProvider).getTagByIDLoader.loadMany(uniqueTagIds),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);

  const unknown: string[] = [];
  const foreign: string[] = [];
  for (const [index, id] of uniqueTagIds.entries()) {
    const tag = tags[index];
    if (!tag || tag instanceof Error) {
      unknown.push(id);
    } else if (tag.owner_id !== ownerId) {
      foreign.push(id);
    }
  }
  if (unknown.length > 0) {
    throw new GraphQLError(`Unknown tag id(s): ${unknown.join(', ')}`);
  }
  if (foreign.length > 0) {
    throw new GraphQLError(
      `Tag id(s) belong to a different business than ${targetDescription}: ${foreign.join(', ')}`,
    );
  }
  return uniqueTagIds;
}
