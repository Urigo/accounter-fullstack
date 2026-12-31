import { describe, expect, it } from 'vitest';
import { irsCodeUpdateParams } from '../financial-entities.helper.js';

describe('irsCodeUpdateParams', () => {
  it('keeps the stored IRS code when the field is omitted', () => {
    expect(irsCodeUpdateParams({})).toEqual({ irsCode: null, clearIrsCode: false });
  });

  it('clears the IRS code for an explicit null, so the sort code default applies', () => {
    expect(irsCodeUpdateParams({ irsCode: null })).toEqual({ irsCode: null, clearIrsCode: true });
  });

  it('sets a new IRS code', () => {
    expect(irsCodeUpdateParams({ irsCode: 2300 })).toEqual({ irsCode: 2300, clearIrsCode: false });
  });
});
