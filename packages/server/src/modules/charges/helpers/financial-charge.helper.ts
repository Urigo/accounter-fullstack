import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { TagsProvider } from '../../tags/providers/tags.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import { IGetChargesByIdsResult } from '../types.js';

const FINANCIAL_TAG_NAME = 'financial';

/** The id of the "financial" tag every generated financial charge carries */
export async function getFinancialTagId(injector: Injector): Promise<string> {
  const tag = await injector
    .get(TagsProvider)
    .getTagByNameLoader.load(FINANCIAL_TAG_NAME)
    .catch(() => {
      throw new GraphQLError(`Error finding "${FINANCIAL_TAG_NAME}" tag`);
    });

  if (!tag?.id) {
    throw new GraphQLError(`"${FINANCIAL_TAG_NAME}" tag not found`);
  }
  return tag.id;
}

/**
 * Inserts a FINANCIAL charge and tags it "financial", on `client` when given (inside a
 * `transaction()` scope), and returns the new charge's id. Reads nothing through a DataLoader, so it
 * is safe inside a scope: look the tag up with {@link getFinancialTagId} before the scope opens.
 */
export async function insertTaggedFinancialCharge(
  injector: Injector,
  params: { ownerId: string; taxCategoryId: string; description: string; tagId: string },
  client?: PoolClient,
): Promise<string> {
  const charge = await injector.get(ChargesProvider).generateCharge(
    {
      ownerId: params.ownerId,
      userDescription: params.description,
      type: 'FINANCIAL',
      taxCategoryId: params.taxCategoryId,
    },
    client,
  );

  if (!charge) {
    throw new Error('Error creating new charge');
  }

  await injector
    .get(ChargeTagsProvider)
    .insertChargeTag({ chargeId: charge.id, tagId: params.tagId }, client)
    .catch(() => {
      throw new GraphQLError(
        `Error adding "${FINANCIAL_TAG_NAME}" tag to charge ID="${charge.id}"`,
      );
    });

  return charge.id;
}

/** The full record of a charge just created */
export async function loadGeneratedCharge(
  injector: Injector,
  chargeId: string,
): Promise<IGetChargesByIdsResult> {
  const extendedCharge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
  if (!extendedCharge) {
    throw new Error('Error creating new charge');
  }
  return extendedCharge;
}

export async function generateAndTagCharge(
  injector: Injector,
  ownerId: string,
  taxCategoryId: string,
  description: string,
): Promise<IGetChargesByIdsResult> {
  const tagId = await getFinancialTagId(injector);
  const chargeId = await insertTaggedFinancialCharge(injector, {
    ownerId,
    taxCategoryId,
    description,
    tagId,
  });
  return loadGeneratedCharge(injector, chargeId);
}
