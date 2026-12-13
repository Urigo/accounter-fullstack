import type { GraphQLTaggedNode } from 'relay-runtime';
import { describe, expect, it } from 'vitest';
import type { ChargeExpansionPart } from '../charge-expansion.js';
import { mergeExpansion, partSource } from '../expansion-data.js';

const part = (name: string, parent: string | null, path: string[]): ChargeExpansionPart => ({
  name,
  parent,
  path,
  fragment: {} as GraphQLTaggedNode,
});

const DOCUMENTS = part('Documents', null, []);
const LEDGER = part('Ledger', null, []);
const VALIDATION = part('Validation', 'Ledger', ['ledger']);
const TRIP_SUMMARY = part('TripSummary', null, ['businessTrip']);
const PARTS = [DOCUMENTS, LEDGER, VALIDATION, TRIP_SUMMARY];

const main = Object.freeze({
  id: 'charge-1',
  __typename: 'CommonCharge',
  metadata: Object.freeze({ documentsCount: 2 }),
  businessTrip: Object.freeze({ id: 'trip-1', name: 'Berlin' }),
});

describe('mergeExpansion', () => {
  it('is the charge’s own fields while no part has arrived', () => {
    expect(mergeExpansion(main, PARTS, {})).toEqual(main);
  });

  it('adds each part’s fields as it arrives, and only then', () => {
    const merged = mergeExpansion(main, PARTS, {
      Documents: { id: 'charge-1', additionalDocuments: [{ id: 'doc-1' }] },
    });
    expect(merged.additionalDocuments).toEqual([{ id: 'doc-1' }]);
    // The sections take a field's presence to mean its part is in.
    expect('ledger' in merged).toBe(false);
  });

  it('leaves out the fields Relay has no data for', () => {
    const merged = mergeExpansion(main, PARTS, {
      Documents: { id: 'charge-1', additionalDocuments: [], validCreditCardAmount: undefined },
    });
    expect('validCreditCardAmount' in merged).toBe(false);
    expect(merged.additionalDocuments).toEqual([]);
  });

  it('keeps a field that arrived as null', () => {
    const merged = mergeExpansion(main, PARTS, { Ledger: { id: 'charge-1', ledger: null } });
    expect('ledger' in merged).toBe(true);
    expect(merged.ledger).toBeNull();
  });

  it('puts a nested part on the object it belongs to, without changing what Relay read', () => {
    const ledger = Object.freeze({ records: [{ id: 'record-1' }] });
    const read = {
      Ledger: Object.freeze({ id: 'charge-1', ledger }),
      Validation: Object.freeze({ validate: { matches: ['record-1'] } }),
      TripSummary: Object.freeze({ summary: { errors: [] } }),
    };

    const merged = mergeExpansion(main, PARTS, read);

    expect(merged.ledger).toEqual({
      records: [{ id: 'record-1' }],
      validate: { matches: ['record-1'] },
    });
    expect(merged.businessTrip).toEqual({ id: 'trip-1', name: 'Berlin', summary: { errors: [] } });
    expect(ledger).toEqual({ records: [{ id: 'record-1' }] });
    expect(main.businessTrip).toEqual({ id: 'trip-1', name: 'Berlin' });
  });

  it('waits with a nested part until the part around it has arrived', () => {
    const merged = mergeExpansion(main, PARTS, { Validation: { validate: { matches: [] } } });
    expect('ledger' in merged).toBe(false);
  });
});

describe('partSource', () => {
  it('reads a top-level part from the charge', () => {
    expect(partSource(DOCUMENTS, main, {})).toBe(main);
  });

  it('reads a part on a nested object from that object', () => {
    expect(partSource(TRIP_SUMMARY, main, {})).toBe(main.businessTrip);
  });

  it('has nothing to read while the part around it has not arrived', () => {
    expect(partSource(VALIDATION, main, {})).toBeUndefined();
    const ledger = { records: [] };
    expect(partSource(VALIDATION, main, { Ledger: { ledger } })).toBe(ledger);
  });

  it('has nothing to read when the object is not there', () => {
    expect(partSource(TRIP_SUMMARY, { ...main, businessTrip: null }, {})).toBeUndefined();
    expect(partSource(VALIDATION, main, { Ledger: { ledger: null } })).toBeUndefined();
  });
});
