import { describe, expect, it } from 'vitest';
import { tripsOf } from '../netsuite-documents/documents-table.js';
import { documentsVariables, readDocumentsFilters } from '../netsuite-documents/filters.js';

const onTrip = (id: string) => ({ businessTripId: id, businessTripName: `Trip ${id}` });
const inOffice = { businessTripId: null, businessTripName: null };

describe('tripsOf', () => {
  it('names the trip of a record that Accounter sent', () => {
    expect(tripsOf({ ...onTrip('a'), expenses: [onTrip('a'), onTrip('a')] })).toEqual({
      trips: [{ id: 'a', name: 'Trip a' }],
      hasOffice: false,
    });
    expect(tripsOf({ ...inOffice, expenses: [inOffice] })).toEqual({ trips: [], hasOffice: true });
  });

  it('names every trip of a record that was written in NetSuite, and the office', () => {
    expect(tripsOf({ ...inOffice, expenses: [onTrip('a'), inOffice, onTrip('b')] })).toEqual({
      trips: [
        { id: 'a', name: 'Trip a' },
        { id: 'b', name: 'Trip b' },
      ],
      hasOffice: true,
    });
  });

  it('is of the office when nothing on it is known', () => {
    expect(tripsOf({ ...inOffice, expenses: [] })).toEqual({ trips: [], hasOffice: true });
  });
});

describe('the filters of the records', () => {
  const variables = (address: string) =>
    documentsVariables(readDocumentsFilters(new URLSearchParams(address)), '2026-12-30').filters;

  it('shows what is not paid, however old it is', () => {
    expect(variables('')).toEqual({ employeeId: null, openOnly: true });
  });

  it('shows everything of one year back, of one employee', () => {
    expect(variables('show=all&employee=e1')).toEqual({
      employeeId: 'e1',
      fromDate: '2025-12-30',
    });
  });
});
