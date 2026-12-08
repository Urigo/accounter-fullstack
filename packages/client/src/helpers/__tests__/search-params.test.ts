import { describe, expect, it } from 'vitest';
import { parseUuidParam } from '../search-params.js';

describe('parseUuidParam', () => {
  it('returns a UUID as is, in either case', () => {
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e988')).toBe(
      '6a20aa69-57ff-446e-8d6a-1e96d095e988',
    );
    expect(parseUuidParam('6A20AA69-57FF-446E-8D6A-1E96D095E988')).toBe(
      '6A20AA69-57FF-446E-8D6A-1E96D095E988',
    );
  });

  it('ignores a missing or empty parameter', () => {
    expect(parseUuidParam(null)).toBeUndefined();
    expect(parseUuidParam(undefined)).toBeUndefined();
    expect(parseUuidParam('')).toBeUndefined();
  });

  it('ignores a value that is not shaped like a UUID', () => {
    expect(parseUuidParam('not-a-uuid')).toBeUndefined();
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e98')).toBeUndefined();
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e988x')).toBeUndefined();
    expect(parseUuidParam(' 6a20aa69-57ff-446e-8d6a-1e96d095e988')).toBeUndefined();
  });
});
