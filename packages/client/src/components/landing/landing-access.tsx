import type { ReactElement } from 'react';
import { ACCESS_REQUEST_EMAIL, accessRequestMailto } from '@/lib/access-request.js';
import { useLogin } from '../../hooks/use-login.js';
import {
  CopyButton,
  DisplayHeading,
  Lede,
  PublicButton,
  PublicLinkButton,
} from '../public/primitives.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingSection, Ltr } from './landing-ui.js';

/**
 * Who can get in, and what happens next. The closing dark band: one clear action, the four steps
 * a company takes, and the other two ways in as quiet cards.
 */
export function LandingAccess(): ReactElement {
  const login = useLogin();
  const { lang, content } = useLandingContent();
  const { access } = content;

  return (
    <LandingSection id="get-started" tone="ink">
      <div className="mx-auto max-w-3xl text-center">
        <DisplayHeading as="h2" size="h2">
          {access.heading.title}
        </DisplayHeading>
        {access.heading.description ? (
          <Lede className="mx-auto mt-4 max-w-2xl">{access.heading.description}</Lede>
        ) : null}
      </div>

      <div className="mx-auto mt-12 max-w-3xl text-center">
        <h3 className="pub-h3 text-[var(--pub-fg)]">{access.company.title}</h3>
        <p className="mx-auto mt-3 max-w-xl text-base leading-relaxed text-[var(--pub-fg-2)]">
          {access.company.description}
        </p>

        <div className="mt-7 flex justify-center">
          <PublicButton className="pub-btn--lg" onClick={() => void login({ signUp: true })}>
            {access.company.action}
          </PublicButton>
        </div>

        {/* The link needs a mail program. The address can be copied by everyone else. */}
        <p className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-[var(--pub-fg-2)]">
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

        <ol className="mt-12 grid gap-x-8 gap-y-6 text-start sm:grid-cols-2">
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
      </div>

      <div className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-2">
        <section className="rounded-[24px] border border-[var(--pub-line)] bg-[var(--pub-card)] p-6 sm:p-8">
          <h3 className="text-lg font-semibold text-[var(--pub-fg)]">{access.invited.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
            {access.invited.description}
          </p>
          <div className="mt-6">
            <PublicButton variant="secondary" onClick={() => void login()}>
              {access.invited.action}
            </PublicButton>
          </div>
        </section>

        <section className="rounded-[24px] border border-[var(--pub-line)] bg-[var(--pub-card)] p-6 sm:p-8">
          <h3 className="text-lg font-semibold text-[var(--pub-fg)]">{access.selfHost.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
            {access.selfHost.description}
          </p>
          <div className="mt-6">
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
    </LandingSection>
  );
}
