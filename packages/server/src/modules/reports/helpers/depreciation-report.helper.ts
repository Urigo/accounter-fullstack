import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { endOfTimelessYear, startOfTimelessYear } from '../../../shared/helpers/index.js';
import {
  calculateAssetYear,
  calculateDepreciation,
} from '../../depreciation/helpers/asset-depreciation.helper.js';
import {
  loadAssetInput,
  loadDisposalInputs,
} from '../../depreciation/helpers/depreciation-disposals.helper.js';
import { DepreciationCategoriesProvider } from '../../depreciation/providers/depreciation-categories.provider.js';
import { DepreciationDisposalsProvider } from '../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../depreciation/providers/depreciation.provider.js';

export { calculateDepreciation };

/**
 * The yearly depreciation of `ownerId`'s assets, split by depreciation type, and the same total
 * split by depreciation category (`yearlyAmountsByCategory`, for the accumulated depreciation
 * account of each asset group)
 */
export async function calculateDepreciationAmount(
  injector: Injector,
  year: number,
  ownerId: string,
) {
  const depreciationRecords = await injector
    .get(DepreciationProvider)
    .getDepreciationRecordsByDates({
      fromDate: startOfTimelessYear(year),
      toDate: endOfTimelessYear(year),
      ownerId,
    });

  let rndDepreciationYearlyAmount = 0;
  let gnmDepreciationYearlyAmount = 0;
  let marketingDepreciationYearlyAmount = 0;
  const amountByCategory = new Map<string, number>();

  await Promise.all(
    depreciationRecords.map(async record => {
      if (record.owner_id !== ownerId) {
        return;
      }
      const depreciationCategory = await injector
        .get(DepreciationCategoriesProvider)
        .getDepreciationCategoriesByIdLoader.load(record.category);
      if (!depreciationCategory) {
        console.error('No depreciation category for depreciation record', record);
        return;
      }

      const [disposals, asset] = await Promise.all([
        injector
          .get(DepreciationDisposalsProvider)
          .getDisposalsByDepreciationIdLoader.load(record.id),
        loadAssetInput(injector, record, depreciationCategory),
      ]);
      const { yearDepreciation: yearlyDepreciationAmount } = calculateAssetYear(
        asset,
        await loadDisposalInputs(injector, record, disposals),
        year,
      );
      // nothing to add: fully depreciated or disposed of, or in a category that is not depreciated (0%)
      if (yearlyDepreciationAmount === 0) {
        return;
      }

      switch (record.type) {
        case 'RESEARCH_AND_DEVELOPMENT':
          rndDepreciationYearlyAmount += yearlyDepreciationAmount;
          break;
        case 'GENERAL_AND_MANAGEMENT':
          gnmDepreciationYearlyAmount += yearlyDepreciationAmount;
          break;
        case 'MARKETING':
          marketingDepreciationYearlyAmount += yearlyDepreciationAmount;
          break;
        default:
          throw new GraphQLError(`Unknown depreciation record type ${record.type}`);
      }
      amountByCategory.set(
        record.category,
        (amountByCategory.get(record.category) ?? 0) + yearlyDepreciationAmount,
      );
    }),
  );

  const totalDepreciationYearlyAmount =
    rndDepreciationYearlyAmount + gnmDepreciationYearlyAmount + marketingDepreciationYearlyAmount;

  return {
    rndDepreciationYearlyAmount,
    gnmDepreciationYearlyAmount,
    marketingDepreciationYearlyAmount,
    totalDepreciationYearlyAmount,
    yearlyAmountsByCategory: [...amountByCategory.entries()].map(([categoryId, amount]) => ({
      categoryId,
      amount,
    })),
  };
}
