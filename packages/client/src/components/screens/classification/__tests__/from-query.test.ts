import { describe, expect, it } from 'vitest';
import { toClassificationData, type ClassificationQueryData } from '../utils/from-query.js';

const OWNER = 'owner-1';

const data: ClassificationQueryData = {
  allSortCodesByBusiness: [
    { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
    { key: 900, name: null, defaultIrsCode: null },
  ],
  allFinancialEntities: {
    nodes: [
      {
        __typename: 'LtdFinancialEntity',
        id: 'b1',
        ownerId: OWNER,
        name: 'Acme Ltd',
        isActive: true,
        irsCode: 7110,
        sortCode: { key: 410 },
      },
      {
        __typename: 'TaxCategory',
        id: 't1',
        ownerId: OWNER,
        name: 'Bank fees',
        isActive: false,
        irsCode: null,
        sortCode: null,
      },
      {
        __typename: 'PersonalFinancialEntity',
        id: 'p1',
        ownerId: OWNER,
        name: 'Me',
        isActive: true,
        irsCode: null,
        sortCode: { key: 900 },
      },
      {
        __typename: 'LtdFinancialEntity',
        id: 'other',
        ownerId: 'owner-2',
        name: 'Someone else',
        isActive: true,
        irsCode: null,
        sortCode: null,
      },
    ],
  },
};

describe('toClassificationData', () => {
  it('maps the entities of the owner and their kinds, codes and activity', () => {
    const { entities } = toClassificationData(data, OWNER);
    expect(entities).toEqual([
      {
        id: 'b1',
        name: 'Acme Ltd',
        kind: 'business',
        isActive: true,
        irsCode: 7110,
        sortCode: 410,
      },
      {
        id: 't1',
        name: 'Bank fees',
        kind: 'tax-category',
        isActive: false,
        irsCode: null,
        sortCode: null,
      },
      { id: 'p1', name: 'Me', kind: 'personal', isActive: true, irsCode: null, sortCode: 900 },
    ]);
  });

  it('treats an unknown type as read-only, and sorts the entities by name', () => {
    const { entities } = toClassificationData(
      {
        allFinancialEntities: {
          nodes: [
            { __typename: 'Zed', id: 'z', ownerId: OWNER, name: 'Zed', isActive: true },
            { __typename: 'LtdFinancialEntity', id: 'b', ownerId: OWNER, name: 'beta', isActive: true },
            { __typename: 'TaxCategory', id: 'a', ownerId: OWNER, name: 'Alpha', isActive: true },
          ],
        },
      },
      OWNER,
    );
    expect(entities.map(entity => [entity.id, entity.kind])).toEqual([
      ['a', 'tax-category'],
      ['b', 'business'],
      ['z', 'personal'],
    ]);
  });

  it('drops entities of other businesses in scope', () => {
    const { entities } = toClassificationData(data, OWNER);
    expect(entities.some(entity => entity.id === 'other')).toBe(false);
  });

  it('maps sort codes, with missing names and default codes as null', () => {
    expect(toClassificationData(data, OWNER).sortCodes).toEqual([
      { key: 410, name: 'Suppliers', defaultIrsCode: 7110 },
      { key: 900, name: null, defaultIrsCode: null },
    ]);
  });

  it('keeps no entity while the owner is unknown, and copes with no data', () => {
    expect(toClassificationData(data, undefined).entities).toEqual([]);
    expect(toClassificationData(undefined, OWNER)).toEqual({ entities: [], sortCodes: [] });
    expect(
      toClassificationData({ allSortCodesByBusiness: null, allFinancialEntities: null }, OWNER),
    ).toEqual({ entities: [], sortCodes: [] });
  });
});
