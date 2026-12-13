import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { form6111DomesticRevenue } from '../form-901a-6111-cross-check.helper.js';

const isActiveReportOwner = vi.hoisted(() => vi.fn());
vi.mock('../../../auth/helpers/report-owner.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../auth/helpers/report-owner.helper.js')>()),
  isActiveReportOwner,
}));

const getShaam6111Data = vi.hoisted(() => vi.fn());
vi.mock('../../../reports/helpers/shaam6111.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../reports/helpers/shaam6111.helper.js')>()),
  getShaam6111Data,
}));

const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
const YEAR = 2024;
const injector = {} as Injector;

/** A 6111 profit-and-loss made of `[code, amount]` lines. */
function reportOf(lines: Array<[number, number]>) {
  return {
    reportData: { profitAndLoss: lines.map(([code, amount]) => ({ code, amount })) },
  };
}

beforeEach(() => {
  isActiveReportOwner.mockReset();
  getShaam6111Data.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('form6111DomesticRevenue (characterisation of the 901א cross-check guard)', () => {
  it('sums the domestic revenue lines of the active owner and counts the non-zero ones', async () => {
    isActiveReportOwner.mockResolvedValue(true);
    getShaam6111Data.mockResolvedValue(
      reportOf([
        [1010, 600_000],
        [1015, 400_000],
        [1025, 0],
        [1100, 999_999], // not a domestic revenue code
      ]),
    );
    expect(await form6111DomesticRevenue(injector, OWNER_ID, YEAR)).toEqual({
      amount: 1_000_000,
      lineCount: 2,
    });
    expect(isActiveReportOwner).toHaveBeenCalledWith(injector, OWNER_ID);
    expect(getShaam6111Data).toHaveBeenCalledWith(injector, OWNER_ID, YEAR);
  });

  it('skips another business with an INFO issue and does not compute 6111', async () => {
    isActiveReportOwner.mockResolvedValue(false);
    expect(await form6111DomesticRevenue(injector, OWNER_ID, YEAR)).toEqual({
      issue: {
        code: 'FORM_6111_CROSS_CHECK_SKIPPED',
        severity: 'INFO',
        message:
          'The Israel row was not compared with form 6111: the report is for a business other than the active one, and the 6111 figures can only be computed for the active business.',
      },
    });
    expect(getShaam6111Data).not.toHaveBeenCalled();
  });

  it('shows the message of a GraphQLError failure of the 6111 computation', async () => {
    isActiveReportOwner.mockResolvedValue(true);
    getShaam6111Data.mockRejectedValue(new GraphQLError('No tax rate for year'));
    expect(await form6111DomesticRevenue(injector, OWNER_ID, YEAR)).toEqual({
      issue: {
        code: 'FORM_6111_CROSS_CHECK_UNAVAILABLE',
        severity: 'INFO',
        message:
          'The Israel row was not compared with form 6111, which could not be computed: No tax rate for year',
      },
    });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it('keeps the message of an unexpected failure out of the issue', async () => {
    isActiveReportOwner.mockResolvedValue(true);
    getShaam6111Data.mockRejectedValue(new Error('connect ECONNREFUSED (secret detail)'));
    expect(await form6111DomesticRevenue(injector, OWNER_ID, YEAR)).toEqual({
      issue: {
        code: 'FORM_6111_CROSS_CHECK_UNAVAILABLE',
        severity: 'INFO',
        message:
          'The Israel row was not compared with form 6111: the 6111 cross-check could not be computed.',
      },
    });
  });

  it('propagates a failure of the active-business check (no skip, also for FORBIDDEN)', async () => {
    const forbidden = new GraphQLError('No active business', {
      extensions: { code: 'FORBIDDEN' },
    });
    isActiveReportOwner.mockRejectedValue(forbidden);
    await expect(form6111DomesticRevenue(injector, OWNER_ID, YEAR)).rejects.toBe(forbidden);
    expect(getShaam6111Data).not.toHaveBeenCalled();
  });
});
