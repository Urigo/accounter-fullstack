import type { ReactElement } from 'react';
import { describeAppEnvironment } from '../../lib/app-environment.js';
import { cn } from '../../lib/utils.js';
import { resolveGraphQLUrl } from '../../providers/urql.js';

const TONE = {
  LOCAL: 'bg-sky-100 text-sky-900 border-sky-300',
  STAGING: 'bg-orange-100 text-orange-900 border-orange-300',
  PREVIEW: 'bg-violet-100 text-violet-900 border-violet-300',
} as const;

/** Marks a build that does not show the production books. Production shows nothing. */
export function EnvironmentBadge(): ReactElement | null {
  const environment = describeAppEnvironment(resolveGraphQLUrl(), import.meta.env.MODE);
  if (!environment) {
    return null;
  }
  return (
    <span
      className={cn(
        'rounded-sm border px-1.5 py-0.5 text-xs font-semibold tracking-wide',
        TONE[environment.label],
      )}
      title={environment.description}
      data-slot="environment-badge"
    >
      {environment.label}
    </span>
  );
}
