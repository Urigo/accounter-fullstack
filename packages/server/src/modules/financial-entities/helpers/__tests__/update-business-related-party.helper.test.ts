import { describe, expect, it } from 'vitest';
import { relatedPartyParams } from '../update-business.helper.js';

describe('relatedPartyParams', () => {
  it('leaves both columns alone when the fields are omitted', () => {
    expect(relatedPartyParams({})).toEqual({
      setRelatedPartyRelation: null,
      relatedPartyRelation: null,
      setRndRole: null,
      rndRole: null,
    });
  });

  it('sets a relation and a role', () => {
    expect(relatedPartyParams({ relatedPartyRelation: 'PARENT', rndRole: 'SUBCONTRACTOR' })).toEqual({
      setRelatedPartyRelation: true,
      relatedPartyRelation: 'PARENT',
      setRndRole: true,
      rndRole: 'SUBCONTRACTOR',
    });
  });

  it('clears a column with UNRELATED or DEFAULT: the flag is set, the value is null', () => {
    expect(relatedPartyParams({ relatedPartyRelation: 'UNRELATED', rndRole: 'DEFAULT' })).toEqual({
      setRelatedPartyRelation: true,
      relatedPartyRelation: null,
      setRndRole: true,
      rndRole: null,
    });
  });
});
