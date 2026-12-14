import { describe, expect, it } from 'vitest';
import { sourceOfChange } from '../charge-change-history.helper.js';

describe('sourceOfChange', () => {
  it.each([
    [{ agent_client: 'accounter-mcp', auth_type: 'jwt' }, 'AGENT'],
    [{ agent_client: 'accounter-mcp', auth_type: 'devBypass' }, 'AGENT'],
    [{ agent_client: null, auth_type: 'jwt' }, 'USER'],
    [{ agent_client: null, auth_type: 'devBypass' }, 'USER'],
    [{ agent_client: null, auth_type: 'apiKey' }, 'API_KEY'],
    [{ agent_client: null, auth_type: 'gatewayControlPlane' }, 'SYSTEM'],
    [{ agent_client: null, auth_type: 'system' }, 'SYSTEM'],
    [{ agent_client: null, auth_type: null }, 'DATABASE'],
    [{ agent_client: '', auth_type: '' }, 'DATABASE'],
  ] as const)('%o is %s', (row, source) => {
    expect(sourceOfChange(row)).toBe(source);
  });
});
