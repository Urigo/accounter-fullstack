import { isEnrichedFilteredCharge } from '../../charges/helpers/common.helper.js';
import { ChargeTagsProvider } from '../providers/charge-tags.provider.js';
import { TagsProvider } from '../providers/tags.provider.js';
import type { IGetTagsByIDsResult, TagsModule } from '../types.js';

export const commonTagsChargeFields: TagsModule.ChargeResolvers = {
  tags: async (DbCharge, _, { injector }) => {
    // A charge from the charges list carries its tag ids, so only the tags themselves are read.
    if (isEnrichedFilteredCharge(DbCharge)) {
      const tagIds = (DbCharge.tags ?? []).filter((id): id is string => !!id);
      if (tagIds.length === 0) {
        return [];
      }
      const tags = await injector.get(TagsProvider).getTagByIDLoader.loadMany(tagIds);
      return tags.filter((tag): tag is IGetTagsByIDsResult => !!tag && !(tag instanceof Error));
    }
    return injector
      .get(ChargeTagsProvider)
      .getTagsByChargeIDLoader.load(DbCharge.id)
      .then(res => {
        if (!res) {
          return [];
        }
        return res;
      });
  },
};
