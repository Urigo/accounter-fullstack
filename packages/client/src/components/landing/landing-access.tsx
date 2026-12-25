import type { ReactElement } from 'react';
import { ACCESS_REQUEST_EMAIL, accessRequestMailto } from '@/lib/access-request.js';
import { useLogin } from '../../hooks/use-login.js';
import { CopyButton, PublicButton, PublicLinkButton } from '../public/primitives.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingIntro, LandingSection, Ltr } from './landing-ui.js';

/**
 * Who can get in, and what happens next. A company's request is sent from the app, by the person
 * who will own the workspace: they create a login, and the screen they land on has the form. The
 * email is here for someone who would rather write first.
 */
export function LandingAccess(): ReactElement {
  const login = useLogin();
  const { lang, content } = useLandingContent();
  const { access } = content;

  return (
    <LandingSection id="get-started" tone="paper" className="border-t border-[var(--pub-line)]">
      <LandingIntro heading={access.heading} />

      <div className="mt-10 grid gap-12 lg:mt-14 lg:grid-cols-12 lg:gap-14">
        <div className="min-w-0 lg:col-span-7">
          <h3 className="pub-h3 text-[var(--pub-fg)]">{access.company.title}</h3>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-[var(--pub-fg-2)]">
            {access.company.description}
          </p>

          <ol className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {access.company.steps.map((step, index) => (
              <li key={step} className="flex gap-3 border-t border-[var(--pub-line)] pt-4">
                <span
                  aria-hidden="true"
                  className="pub-mono text-xs font-medium text-[var(--pub-accent-fg)]"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <p className="text-sm leading-relaxed text-[var(--pub-fg-2)]">{step}</p>
              </li>
            ))}
          </ol>

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-4">
            <PublicButton className="pub-btn--lg" onClick={() => void login({ signUp: true })}>
              {access.company.action}
            </PublicButton>
            {/* The link needs a mail program. The address can be copied by everyone else. */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--pub-fg-2)]">
              {access.company.orWrite}
              <a
                href={accessRequestMailto(lang)}
                className="pub-mono rounded-sm font-medium text-[var(--pub-fg)] underline decoration-[var(--pub-accent)] decoration-[1.5px] underline-offset-[3px]"
              >
                <Ltr>{ACCESS_REQUEST_EMAIL}</Ltr>
              </a>
              <CopyButton
                value={ACCESS_REQUEST_EMAIL}
                label={access.company.copy}
                copiedLabel={access.company.copied}
              />
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-8 lg:col-span-5">
          <section className="border-t border-[var(--pub-line)] pt-5">
            <h3 className="text-lg font-semibold text-[var(--pub-fg)]">{access.invited.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {access.invited.description}
            </p>
            <div className="mt-5">
              <PublicButton variant="secondary" onClick={() => void login()}>
                {access.invited.action}
              </PublicButton>
            </div>
          </section>

          <section className="border-t border-[var(--pub-line)] pt-5">
            <h3 className="text-lg font-semibold text-[var(--pub-fg)]">{access.selfHost.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {access.selfHost.description}
            </p>
            <div className="mt-5">
              <PublicLinkButton
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                variant="secondary"
              >
                {access.selfHost.action}
              </PublicLinkButton>
            </div>
          </section>
        </div>
      </div>
    </LandingSection>
  );
}
