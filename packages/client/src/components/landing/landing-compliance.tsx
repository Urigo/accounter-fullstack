import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { publicPath } from './landing-seo.js';
import { Section, SectionHeading } from './landing-ui.js';

/**
 * A table, not cards: the reader is checking whether the form they file is on
 * the list, and a list of codes is scanned down its first column.
 */
export function LandingCompliance(): ReactElement {
  const { lang, content } = useLandingContent();
  const { compliance } = content;

  return (
    <Section id="compliance">
      <SectionHeading {...compliance.heading} />

      <div className="mt-12 overflow-hidden rounded-hc-lg bg-hc-surface shadow-hc-card">
        <table className="w-full text-start">
          <thead>
            <tr className="border-b border-hc-line bg-hc-inset">
              <th
                scope="col"
                className="hc-overline w-28 px-5 sm:w-40 py-3 text-start text-hc-fg-3"
              >
                {compliance.columns.code}
              </th>
              <th scope="col" className="hc-overline px-5 py-3 text-start text-hc-fg-3">
                {compliance.columns.what}
              </th>
            </tr>
          </thead>
          <tbody>
            {compliance.rows.map(row => (
              <tr key={row.code} className="border-b border-hc-line-subtle last:border-b-0">
                <th scope="row" className="px-5 py-3.5 text-start align-baseline font-normal">
                  <span className="font-hc-mono text-sm text-hc-fg">{row.code}</span>
                </th>
                <td className="px-5 py-3.5 align-baseline">
                  <div className="flex flex-col gap-x-6 gap-y-1 lg:flex-row lg:items-baseline">
                    <span className="hc-heading text-hc-fg lg:w-72 lg:shrink-0">
                      {row.topic ? (
                        <a
                          href={publicPath({ lang, topic: row.topic })}
                          className="hc-focus rounded-hc-xs underline decoration-hc-accent-edge decoration-2 underline-offset-4"
                        >
                          {row.title}
                        </a>
                      ) : (
                        row.title
                      )}
                    </span>
                    <span className="hc-voice-body text-hc-fg-2">{row.description}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* The first row of the table, as the month it is built from. */}
      <LandingScreen name="vat-report" className="mt-12" />
    </Section>
  );
}
