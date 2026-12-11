import { describe, expect, it } from 'vitest';
import { mytradeDate } from '../xml-json-list.js';

describe('mytradeDate', () => {
  it.each(['0001-01-01T00:00:00', '0099-12-31', '2024-01-15T00:00:00+02:00', '2024-02-29'])(
    'reads %s as a calendar day, in any year',
    value => {
      expect(mytradeDate.safeParse(value).success).toBe(true);
    },
  );

  it.each(['2024-02-30', '2023-02-29', '2024-13-01', '0001-00-01'])(
    'refuses %s, which is not a calendar day',
    value => {
      const result = mytradeDate.safeParse(value);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(`${value} is not a calendar date`);
    },
  );
});
