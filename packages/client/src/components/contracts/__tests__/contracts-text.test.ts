import { describe, expect, it } from 'vitest';
import { describeContracts, type ContractTerms } from '../contracts-model.js';
import { termNote } from '../contracts-text.js';

const TODAY = '2027-01-15';

const noteOf = (
  fields: Partial<Pick<ContractTerms, 'startDate' | 'endDate' | 'isActive'>>,
): string => {
  const contract: ContractTerms = {
    id: 'contract',
    client: { id: 'client' },
    isActive: true,
    product: 'HIVE',
    startDate: '2026-01-01',
    endDate: '2027-12-31',
    amount: { raw: 100 },
    issueBlocker: null,
    ...fields,
  };
  return termNote(describeContracts([contract], TODAY)[0], TODAY);
};

describe('how far today is from the term of a contract', () => {
  it.each<[ContractTerms['endDate'], string]>([
    ['2027-01-12', 'Ended 3 days ago'],
    ['2027-01-14', 'Ended yesterday'],
    ['2027-01-15', 'Ends today'],
    ['2027-01-16', 'Ends tomorrow'],
    ['2027-01-17', '2 days left'],
  ])('ends on %s: %s', (endDate, note) => {
    expect(noteOf({ endDate })).toBe(note);
  });

  it.each<[ContractTerms['startDate'], string]>([
    ['2027-01-16', 'Starts tomorrow'],
    ['2027-01-18', 'Starts in 3 days'],
  ])('starts on %s: %s', (startDate, note) => {
    expect(noteOf({ startDate })).toBe(note);
  });

  it('says nothing of a retired contract', () => {
    expect(noteOf({ endDate: '2026-12-31', isActive: false })).toBe('');
  });
});
