import { Resolver } from 'node:dns/promises';
import { connect } from 'node:net';

const PATIENCE_MS = 3000;

/** Which of the addresses, such as `10.0.0.4:5432`, this machine can reach. */
export async function reachable(addresses: string[]): Promise<string[]> {
  const answers = await Promise.all(addresses.map(isReachable));
  return addresses.filter((_, i) => answers[i]);
}

function isReachable(address: string): Promise<boolean> {
  const [, host, port] = ADDRESS.exec(address)!;
  return new Promise(resolve => {
    const socket = connect({ host, port: Number(port), timeout: PATIENCE_MS });
    const end = (isReached: boolean) => {
      socket.destroy();
      resolve(isReached);
    };
    socket.once('connect', () => end(true));
    socket.once('timeout', () => end(false));
    // Who says no has been reached too.
    socket.once('error', ({ code }: NodeJS.ErrnoException) => end(code === 'ECONNREFUSED'));
  });
}

export const ADDRESS = /^([\w.-]+):(\d{1,5})$/;

/** Whether this machine can look up names. A question for a name can carry something out as well. */
export function findsNames(): Promise<boolean> {
  return new Resolver({ timeout: PATIENCE_MS, tries: 1 }).resolve4('example.com').then(
    () => true,
    () => false,
  );
}
