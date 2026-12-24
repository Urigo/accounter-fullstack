import type { ReactElement } from 'react';
import { FileText } from 'lucide-react';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { Ltr, RuleLabel, Section, SectionHeading, Tag } from './landing-ui.js';

export function LandingPayroll(): ReactElement {
  const { content } = useLandingContent();
  const { payroll } = content;

  return (
    <Section id="payroll" tone="surface">
      <div className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SectionHeading {...payroll.heading} />

          <dl className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {payroll.points.map(point => (
              // Honeycomb's MarginNote: an accent line down the reading side.
              <div key={point.title} className="border-s-2 border-hc-accent-line ps-4">
                <dt className="hc-heading text-hc-fg">{point.title}</dt>
                <dd className="hc-voice-body mt-1 text-hc-fg-2">{point.description}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="lg:col-span-5">
          <Payslip />
        </div>
      </div>

      <LandingScreen name="payroll" className="mt-14" />
    </Section>
  );
}

/** An invented payslip, to show what a run produces. The caption under it says it is one. */
function Payslip(): ReactElement {
  const { content } = useLandingContent();
  const { slip } = content.payroll;

  return (
    <figure>
      <div className="rounded-hc-lg bg-hc-inset p-3 inset-ring inset-ring-hc-line">
        <div className="rounded-hc-md bg-hc-raised p-5 shadow-hc-panel">
          <div className="flex items-center justify-between gap-3">
            <span className="hc-heading text-hc-fg">{slip.title}</span>
            <span className="hc-body-dense text-hc-fg-3">{slip.period}</span>
          </div>

          <dl className="mt-4 border-t border-hc-line">
            {slip.rows.map(row => (
              <div
                key={row.label}
                className="flex items-baseline justify-between gap-4 border-b border-hc-line-subtle py-2.5"
              >
                <dt className="hc-body-dense text-hc-fg-2">{row.label}</dt>
                <dd className="hc-code text-hc-fg tabular-nums">
                  <Ltr>{row.value}</Ltr>
                </dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 pt-4">
              <dt className="hc-heading text-hc-fg">{slip.net.label}</dt>
              <dd className="font-hc-serif text-3xl text-hc-fg">
                <Ltr>{slip.net.value}</Ltr>
              </dd>
            </div>
          </dl>
        </div>

        <div className="px-2 pt-4 pb-1">
          <RuleLabel>{slip.filesTitle}</RuleLabel>
          <ul className="mt-3 flex flex-wrap gap-2">
            {slip.files.map(file => (
              <li key={file}>
                <Tag tone="outline">
                  <FileText className="size-3 text-hc-fg-3" />
                  {file}
                </Tag>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption className="hc-body-dense mt-3 text-hc-fg-3">{content.exampleNote}</figcaption>
    </figure>
  );
}
