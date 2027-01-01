import { describe, expect, it } from 'vitest';
import { commonFinancialAccountFields } from '../common.js';

const privateOrBusiness = commonFinancialAccountFields.privateOrBusiness as unknown as (account: {
  private_business: string;
}) => string;

describe('whether an account is private or business', () => {
  it.each([
    ['BUSINESS', 'BUSINESS'],
    // what an account gets when nothing is written
    ['business', 'BUSINESS'],
    ['PRIVATE', 'PRIVATE'],
    ['Private', 'PRIVATE'],
  ])('reads a stored %s as %s', (stored, answer) => {
    expect(privateOrBusiness({ private_business: stored })).toBe(answer);
  });

  it('refuses any other value', () => {
    expect(() => privateOrBusiness({ private_business: 'shared' })).toThrow(
      'Unknown privateOrBusiness type: shared',
    );
  });
});
