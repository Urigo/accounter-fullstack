import { describe, expect, it } from 'vitest';
import type { DownloadCsv_report$data } from '../../../../relay/__generated__/DownloadCsv_report.graphql.js';
import { convertToCSV, unclassifiedAccountsWithOpening } from '../download-csv.js';

const money = (raw: number) => ({ raw, formatted: `₪${raw}` });

type Card = DownloadCsv_report$data['financialEntitiesInfo'][number];

function card(
  id: string,
  name: string,
  sortCode: number | null,
  opening: number,
  movements: number[],
): Card {
  let balance = opening;
  const records = movements.map((amount, index) => {
    balance += amount;
    return {
      id: `${id}-${index}`,
      amount: money(amount),
      invoiceDate: '2025-03-01',
      valueDate: '2025-03-01',
      description: null,
      reference: null,
      counterParty: null,
      balance,
    };
  });
  return {
    entity: {
      id,
      name,
      sortCode: sortCode == null ? null : { id: `sc-${sortCode}`, key: sortCode },
    },
    openingBalance: money(opening),
    totalCredit: money(movements.filter(m => m > 0).reduce((a, b) => a + b, 0)),
    totalDebit: money(-movements.filter(m => m < 0).reduce((a, b) => a + b, 0)),
    closingBalance: money(balance),
    records,
  } as unknown as Card;
}

// 2025: the bank opens at -800, revenue at zero, and the earlier years' result is 800
const report = {
  id: '2025-ledger-report',
  year: 2025,
  priorYearsResult: money(800),
  financialEntitiesInfo: [
    card('bank', 'Bank', 100, -800, [-500]),
    card('revenue', 'Revenue', 800, 0, [500]),
  ],
} as unknown as DownloadCsv_report$data;

describe('yearly ledger CSV', () => {
  it('ends with the prior years result, opening and closing at the same amount', () => {
    const lines = convertToCSV(report).split('\r\n');

    expect(lines.slice(-3)).toEqual([
      'Retained earnings (prior years),',
      ',Opening Balance,,,,,,,,800.00',
      'Total,Retained earnings (prior years),,,,,,,,800.00',
    ]);
  });

  it('opens the profit and loss card at zero, and the openings add up to zero', () => {
    const lines = convertToCSV(report).split('\r\n');
    const openings = lines
      .filter(line => line.startsWith(',Opening Balance,'))
      .map(line => Number(line.split(',').at(-1)));

    expect(openings).toEqual([-800, 0, 800]);
    expect(openings.reduce((sum, opening) => sum + opening, 0)).toBe(0);
  });
});

describe('yearly ledger CSV with a retained earnings account', () => {
  // the server put the earlier years' 800 in the opening balance of the account's card
  const onAccount = {
    ...report,
    retainedEarningsAccount: { id: 'retained' },
    financialEntitiesInfo: [
      ...report.financialEntitiesInfo,
      card('retained', 'Retained earnings', 600, 800, []),
    ],
  } as unknown as DownloadCsv_report$data;

  it('has no prior years line, and the openings of the cards add up to zero', () => {
    const csv = convertToCSV(onAccount);
    expect(csv).not.toContain('Retained earnings (prior years)');

    const openings = csv
      .split('\r\n')
      .filter(line => line.startsWith(',Opening Balance,'))
      .map(line => Number(line.split(',').at(-1)));
    expect(openings).toEqual([-800, 0, 800]);
  });
});

describe('unclassifiedAccountsWithOpening', () => {
  it('lists the accounts with no sort code that open with a balance', () => {
    const cards = [
      card('bank', 'Bank', 100, -800, []),
      card('misc', 'Misc', null, -70, []),
      card('new', 'New this year', null, 0, [-10]),
    ];

    expect(unclassifiedAccountsWithOpening(cards).map(c => c.entity.id)).toEqual(['misc']);
  });
});
