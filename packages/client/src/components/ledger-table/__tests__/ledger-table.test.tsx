import { Kind, type DocumentNode, type SelectionSetNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  LedgerRecordsTableFieldsFragmentDoc,
  ProposedLedgerRecordFieldsFragmentDoc,
} from '@/gql/graphql.js';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { LedgerTable } from '../index.js';

type Records = Parameters<typeof LedgerTable>[0]['ledgerRecordsData'];
type Proposals = NonNullable<Parameters<typeof LedgerTable>[0]['ledgerDiffData']>;

const amount = (formatted: string, raw: number) => ({ formatted, raw });

/** The fields both a stored record and a proposed one carry. */
function values(description: string) {
  return {
    creditAccount1: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Acme' },
    creditAccount2: null,
    debitAccount1: { __typename: 'TaxCategory', id: 'tax-1', name: 'Office' },
    debitAccount2: null,
    creditAmount1: null,
    creditAmount2: null,
    debitAmount1: null,
    debitAmount2: null,
    localCurrencyCreditAmount1: amount('₪ 100.00', 100),
    localCurrencyCreditAmount2: null,
    localCurrencyDebitAmount1: amount('₪ 100.00', 100),
    localCurrencyDebitAmount2: null,
    invoiceDate: '2025-01-02',
    valueDate: '2025-01-02',
    description,
    reference: null,
  };
}

const record = (id: string, description: string) => ({ id, ...values(description) });
const proposal = (replacesRecordId: string | null, description: string) => ({
  replacesRecordId,
  ...values(description),
});

function render(props: { records: unknown[]; proposals?: unknown[]; matches?: string[] }) {
  const { container } = renderWithRouter(
    <LedgerTable
      ledgerRecordsData={props.records as Records}
      ledgerDiffData={props.proposals as Proposals | undefined}
      matches={props.matches}
    />,
  );
  return [...container.querySelectorAll('tbody tr')].map(row => ({
    text: row.textContent ?? '',
    className: row.className,
  }));
}

describe('LedgerTable', () => {
  it('shows the stored records as they are when there is nothing to compare them with', () => {
    const rows = render({ records: [record('record-1', 'Rent'), record('record-2', 'Phone')] });

    expect(rows).toHaveLength(2);
    expect(rows.some(row => /bg-(green|red|yellow)-100/.test(row.className))).toBe(false);
  });

  it('marks a record by what generating the ledger again would do to it', () => {
    const rows = render({
      records: [
        record('record-1', 'Unchanged'),
        record('record-2', 'Old text'),
        record('record-3', 'No longer generated'),
      ],
      // record-1 comes out the same; record-2 would be replaced; record-3 has no counterpart.
      matches: ['record-1'],
      proposals: [proposal('record-2', 'New text'), proposal(null, 'Brand new')],
    });

    const row = (text: string) => rows.find(candidate => candidate.text.includes(text))!;
    expect(rows).toHaveLength(4);
    expect(row('Unchanged').className).not.toMatch(/bg-(green|red|yellow)-100/);
    // The replaced record shows both texts, in the row of the stored one.
    expect(row('Old text').className).toContain('bg-yellow-100/30');
    expect(row('Old text').text).toContain('New text');
    expect(row('No longer generated').className).toContain('bg-red-100/30');
    expect(row('Brand new').className).toContain('bg-green-100/30');
  });

  it('adds every record that would be added, though none of them has an id', () => {
    const rows = render({
      records: [],
      matches: [],
      proposals: [proposal(null, 'First new'), proposal(null, 'Second new')],
    });

    expect(rows.map(row => row.className.includes('bg-green-100/30'))).toEqual([true, true]);
    expect(rows.some(row => row.text.includes('First new'))).toBe(true);
    expect(rows.some(row => row.text.includes('Second new'))).toBe(true);
  });
});

/** Every field a fragment reads, as a path of field names. */
function fieldPaths(document: DocumentNode): Set<string> {
  const paths = new Set<string>();
  const walk = (selectionSet: SelectionSetNode, prefix: string): void => {
    for (const selection of selectionSet.selections) {
      if (selection.kind !== Kind.FIELD) {
        throw new Error('The ledger record fragments are expected to select fields only.');
      }
      const key = `${prefix}${selection.name.value}`;
      if (selection.selectionSet) {
        walk(selection.selectionSet, `${key}.`);
      } else {
        paths.add(key);
      }
    }
  };
  const [fragment] = document.definitions;
  if (fragment?.kind !== Kind.FRAGMENT_DEFINITION) {
    throw new Error('Expected a fragment document.');
  }
  walk(fragment.selectionSet, '');
  return paths;
}

describe('the stored and the proposed record fragments', () => {
  // The table shows a proposed record in the columns of a stored one, so the two fragments must
  // read the same fields. They are on different types, so each lists them itself.
  it('read the same fields, apart from the one that tells them apart', () => {
    const stored = fieldPaths(LedgerRecordsTableFieldsFragmentDoc as unknown as DocumentNode);
    const proposed = fieldPaths(ProposedLedgerRecordFieldsFragmentDoc as unknown as DocumentNode);

    expect(stored.delete('id')).toBe(true);
    expect(proposed.delete('replacesRecordId')).toBe(true);
    expect([...proposed].sort()).toEqual([...stored].sort());
  });
});
