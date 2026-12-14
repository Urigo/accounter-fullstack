import type { ChargeChangeSource } from '../../../__generated__/types.js';

/**
 * How a recorded change was made, from what the trigger read off the session: an agent header wins
 * (an agent acts for a signed-in user, so it has a user too), then the kind of credential. No
 * credential at all means the change did not come through the server.
 */
export function sourceOfChange(row: {
  agent_client: string | null;
  auth_type: string | null;
}): ChargeChangeSource {
  if (row.agent_client) {
    return 'AGENT';
  }
  switch (row.auth_type) {
    case 'jwt':
    case 'devBypass':
      return 'USER';
    case 'apiKey':
      return 'API_KEY';
    case null:
    case '':
      return 'DATABASE';
    default:
      // 'system', 'gatewayControlPlane': the server acting on its own
      return 'SYSTEM';
  }
}
