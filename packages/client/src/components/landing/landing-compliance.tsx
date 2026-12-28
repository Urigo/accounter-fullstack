import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { LandingIntro, LandingSection, Ltr } from './landing-ui.js';

/**
 * The forms and files a company files, listed by when they are used. The screenshot is the return
 * as the app builds it from the same books.
 */
export function LandingCompliance(): ReactElement {
  const { content } = useLandingContent();
  const { compliance } = content;

  return (
    <LandingSection id="compliance" tone="mist">
      <LandingIntro heading={compliance.heading} />

      <LandingScreen name="vat-report" className="mt-10 lg:mt-14" reveal />

      <div className="mt-14 grid gap-x-10 gap-y-12 md:grid-cols-2 lg:mt-20 lg:grid-cols-3">
        {compliance.groups.map(group => {
          const rows = compliance.rows.filter(row => row.group === group.id);
          return (
            <section key={group.id}>
              <h3 className="pub-h3 text-[var(--pub-fg)]">{group.title}</h3>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-[var(--pub-fg-2)]">
                {group.note}
              </p>
              <ul className="mt-6 border-t border-[var(--pub-line)]">
                {rows.map(row => (
                  <li key={row.code} className="border-b border-[var(--pub-line)] py-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <h4 className="text-base font-semibold text-[var(--pub-fg)]">{row.title}</h4>
                      <Ltr className="pub-mono shrink-0 text-xs text-[var(--pub-accent-fg)]">
                        {row.code}
                      </Ltr>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--pub-fg-2)]">
                      {row.description}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </LandingSection>
  );
}
