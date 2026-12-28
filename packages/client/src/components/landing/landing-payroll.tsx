import type { ReactElement } from 'react';
import { PayslipCard } from '../public/product-visuals.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { LandingIntro, LandingSection } from './landing-ui.js';

export function LandingPayroll(): ReactElement {
  const { content } = useLandingContent();
  const { payroll } = content;

  return (
    <LandingSection id="payroll" tone="paper">
      <LandingIntro heading={payroll.heading} />

      <dl className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        {payroll.points.map(point => (
          <div key={point.title} className="border-t border-[var(--pub-line)] pt-4">
            <dt className="text-base font-semibold text-[var(--pub-fg)]">{point.title}</dt>
            <dd className="mt-1.5 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {point.description}
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-6 text-sm leading-relaxed text-[var(--pub-fg-2)]">
        <span className="font-medium text-[var(--pub-fg)]">{payroll.slip.filesTitle}:</span>{' '}
        {payroll.slip.files.join(', ')}
      </p>

      <div className="mt-12 rounded-[28px] border border-[var(--pub-line)] bg-[var(--pub-bg-2)] p-4 sm:p-8 lg:mt-16 lg:p-10">
        <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-10">
          <LandingScreen name="payroll" className="min-w-0 lg:col-span-7" reveal />
          <div className="min-w-0 lg:col-span-5">
            <PayslipCard slip={payroll.slip} note={content.exampleNote} />
          </div>
        </div>
      </div>
    </LandingSection>
  );
}
