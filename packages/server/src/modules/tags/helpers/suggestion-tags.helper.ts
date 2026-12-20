import { UUID_REGEX } from '../../../shared/constants.js';
import { TagsProvider } from '../providers/tags.provider.js';
import type { IGetTagsByIDsResult } from '../types.js';

/**
 * Resolves a business suggestion's tag references (ids, or names on legacy data). A reference to a
 * tag that no longer exists drops out: a suggestion can outlive the tags it names.
 */
export function loadSuggestionTags(
  tags: readonly string[] | null | undefined,
  injector: GraphQLModules.Context['injector'],
): Promise<IGetTagsByIDsResult[]> {
  const tagsProvider = injector.get(TagsProvider);
  return Promise.all(
    (tags ?? []).map(tag =>
      UUID_REGEX.test(tag)
        ? tagsProvider.getTagByIDLoader.load(tag)
        : tagsProvider.getTagByNameLoader.load(tag),
    ),
  ).then(loaded => loaded.filter(Boolean) as IGetTagsByIDsResult[]);
}
