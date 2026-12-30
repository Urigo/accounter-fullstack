import { describe, expect, it } from 'vitest';
import {
  securityExecutionsCsv,
  securityExecutionsFileName,
  type SecurityExecutionCsvRow,
} from '../security-executions-csv.js';

const amount = (raw: number, currency = 'USD') => ({ raw, currency });

const buy: SecurityExecutionCsvRow = {
  chargeId: 'charge-1',
  execution: {
    tradeDate: '2024-03-09',
    valueDate: '2024-03-11',
    settlementDate: null,
    tradeType: 'BUY',
    transactionType: 'TRADE',
    paymentType: null,
    quantity: 10.5,
    tradePrice: 101.25,
    tradeGrossValue: amount(1063.13),
    netValue: amount(-1070.13),
    netValueIls: amount(-3900.5, 'ILS'),
    tradeCommission: amount(7),
  },
};

describe('securityExecutionsCsv', () => {
  it('writes a header and one line per execution, with raw numbers and ISO dates', () => {
    const [header, line, rest] = securityExecutionsCsv([buy]).split('\r\n');
    expect(header).toBe(
      'Trade Date,Value Date,Settlement Date,Trade Type,Transaction Type,Payment Type,Quantity,Price,Currency,Gross Value,Net Value,Net Value (ILS),Commission,Management Fees,Israel Tax,Settlement Currency,Foreign Tax Withheld,Israel Tax Withheld,Capital Tax Withheld,Charge ID',
    );
    expect(line).toBe(
      '2024-03-09,2024-03-11,,BUY,TRADE,,10.5,101.25,USD,1063.13,-1070.13,-3900.5,7,,,,,,,charge-1',
    );
    expect(rest).toBe('');
  });

  it('names the settlement currency of the withheld tax', () => {
    const csv = securityExecutionsCsv([
      {
        execution: {
          tradeDate: '2024-06-01',
          tradeType: 'DIVIDEND',
          transactionType: 'PAYMENT',
          paymentType: 'CASH_DIVIDEND',
          netValue: amount(80),
          foreignTaxValue: amount(15, 'ILS'),
          israelTaxValueByPayments: amount(0, 'ILS'),
        },
      },
    ]);
    expect(csv.split('\r\n')[1]).toBe(
      '2024-06-01,,,DIVIDEND,PAYMENT,CASH_DIVIDEND,,,USD,,80,,,,,ILS,15,0,,',
    );
  });

  it('quotes a cell that holds a comma or a quote', () => {
    const csv = securityExecutionsCsv([
      { chargeId: 'a,"b"', execution: { tradeDate: '2024-01-01', tradeType: 'BUY', transactionType: 'TRADE' } },
    ]);
    expect(csv.split('\r\n')[1].endsWith(',"a,""b"""')).toBe(true);
  });

  it('writes only the header when there are no executions', () => {
    expect(securityExecutionsCsv([]).split('\r\n')).toHaveLength(2);
  });
});

describe('securityExecutionsFileName', () => {
  it('names the security, and the account when one is picked', () => {
    expect(securityExecutionsFileName('AAPL')).toBe('security_AAPL_executions');
    expect(securityExecutionsFileName('BRK.B', 'Poalim 12/345')).toBe(
      'security_BRK.B_Poalim_12_345_executions',
    );
  });
});
