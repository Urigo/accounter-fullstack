import { describe, expect, it } from 'vitest';
import { matchEmployee } from '../link-employees.helper.js';

const employee = (over: Partial<Parameters<typeof matchEmployee>[0]> = {}) => ({
  id: '501',
  name: 'Dana Example',
  firstName: 'Dana',
  lastName: 'Example',
  email: 'dana@example.com',
  ...over,
});
const person = (id: string, name: string, email: string | null = null) => ({ id, name, email });

describe('matchEmployee', () => {
  it('goes by the email address first', () => {
    const people = [
      person('a', 'Dana Example', 'other@example.com'),
      person('b', 'D. Example', ' Dana@Example.com '),
    ];
    expect(matchEmployee(employee(), [employee()], people)).toBe('b');
  });

  it('goes by the name when the address says nothing', () => {
    const people = [person('a', ' dana  EXAMPLE '), person('b', 'Noa Example')];
    expect(matchEmployee(employee(), [employee()], people)).toBe('a');
    // NetSuite may call them by a number, and know their name as well
    expect(matchEmployee(employee({ name: 'EMP-501' }), [employee()], people)).toBe('a');
  });

  it('does not trust an address that several employees share', () => {
    const everyone = [employee(), { id: '502', email: 'DANA@example.com' }];
    const people = [person('a', 'Office', 'dana@example.com'), person('b', 'Dana Example')];
    expect(matchEmployee(employee(), everyone, people)).toBe('b');
  });

  it('does not guess between two people', () => {
    const namesakes = [person('a', 'Dana Example'), person('b', 'Dana Example')];
    expect(matchEmployee(employee(), [employee()], namesakes)).toBeNull();
    expect(matchEmployee(employee(), [employee()], [])).toBeNull();
  });
});
