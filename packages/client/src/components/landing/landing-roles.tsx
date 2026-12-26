import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';

/** The six people who share one ledger, as a quiet strip at the bottom of the features section. */
export function LandingRoles(): ReactElement {
  const { content } = useLandingContent();
  const { roles } = content;

  return (
    <div className="mt-20 border-t border-[var(--pub-line)] pt-10 lg:mt-28 lg:pt-12">
      <div className="max-w-2xl">
        <h3 className="pub-h3 text-[var(--pub-fg)]">{roles.heading.title}</h3>
        {roles.heading.description ? (
          <p className="mt-2 text-base leading-relaxed text-[var(--pub-fg-2)]">
            {roles.heading.description}
          </p>
        ) : null}
      </div>

      <ul className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
        {roles.items.map(role => (
          <li key={role.title}>
            <h4 className="text-base font-semibold text-[var(--pub-fg)]">{role.title}</h4>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {role.description}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
