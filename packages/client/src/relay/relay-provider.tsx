import type { ReactElement, ReactNode } from 'react';
import { RelayEnvironmentProvider } from 'react-relay';
import { useCurrentRelayEnvironment } from './environment.js';

/**
 * Gives a screen the current environment, and a new one when the user or scope changes. Apart from
 * `environment.ts`, which every page loads to read the user context and needs nothing of
 * `react-relay`.
 */
export function RelayProvider({ children }: { children: ReactNode }): ReactElement {
  const current = useCurrentRelayEnvironment();
  return <RelayEnvironmentProvider environment={current}>{children}</RelayEnvironmentProvider>;
}
