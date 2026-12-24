import { useEffect, useState, type ReactElement } from 'react';
import { ArrowRight, ArrowUpRight, Check, Copy } from 'lucide-react';
import { ACCESS_REQUEST_EMAIL, accessRequestMailto } from '@/lib/access-request.js';
import { useLogin } from '../../hooks/use-login.js';
import { BrandIcon, GITHUB_MARK } from './landing-brand-icons.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { buttonClass, ButtonLink, Ltr, Section, SectionHeading } from './landing-ui.js';

/**
 * Who can get in, and what happens next. Visitors used to meet two buttons, "Log in" and "Request
 * access", with nothing saying which was theirs: signing in without an invitation ends on a screen
 * with no workspace, and the request was a blank email. Each of the three people who arrive here
 * gets their own way in, and the one that takes days says what the days are for.
 *
 * A company's request is sent from the app, by the person who will own the workspace: they create
 * a login, and the screen they land on has the form. The email is still here, for someone who
 * would rather write first.
 */
export function LandingAccess(): ReactElement {
  const login = useLogin();
  const { lang, content } = useLandingContent();
  const { access } = content;

  return (
    <Section id="get-started" tone="surface">
      <SectionHeading {...access.heading} />

      <div className="mt-12 grid gap-6 lg:grid-cols-12">
        <article className="rounded-hc-lg bg-hc-raised p-6 shadow-hc-panel sm:p-8 lg:col-span-7">
          <h3 className="font-hc-serif text-2xl text-hc-fg">{access.company.title}</h3>
          <p className="hc-voice-body mt-2 text-hc-fg-2">{access.company.description}</p>

          <ol className="mt-6 border-b border-hc-line-subtle">
            {access.company.steps.map((step, index) => (
              <li
                key={step}
                className="hc-voice-body flex gap-4 border-t border-hc-line-subtle py-3 text-hc-fg"
              >
                <Ltr className="hc-code pt-0.5 text-hc-fg-3">{index + 1}</Ltr>
                {step}
              </li>
            ))}
          </ol>

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              className={buttonClass('primary', 'lg')}
              onClick={() => void login({ signUp: true })}
            >
              {access.company.action}
              <ArrowRight className="rtl:rotate-180" aria-hidden="true" />
            </button>
            {/* The link needs a mail program. The address can be copied by everyone else. */}
            <p className="hc-body-dense flex flex-wrap items-center gap-x-2 gap-y-1 text-hc-fg-2">
              {access.company.orWrite}
              <a
                href={accessRequestMailto(lang)}
                className="hc-focus rounded-hc-sm underline underline-offset-4"
              >
                <Ltr className="hc-code text-hc-fg">{ACCESS_REQUEST_EMAIL}</Ltr>
              </a>
              <CopyAddress copy={access.company.copy} copied={access.company.copied} />
            </p>
          </div>
        </article>

        <div className="flex flex-col gap-6 lg:col-span-5">
          <article className="flex grow flex-col rounded-hc-lg p-6 inset-ring inset-ring-hc-line">
            <h3 className="font-hc-serif text-2xl text-hc-fg">{access.invited.title}</h3>
            <p className="hc-voice-body mt-2 grow text-hc-fg-2">{access.invited.description}</p>
            <div className="mt-5">
              <button
                type="button"
                className={buttonClass('secondary')}
                onClick={() => void login()}
              >
                {access.invited.action}
              </button>
            </div>
          </article>

          <article className="flex grow flex-col rounded-hc-lg p-6 inset-ring inset-ring-hc-line">
            <h3 className="font-hc-serif text-2xl text-hc-fg">{access.selfHost.title}</h3>
            <p className="hc-voice-body mt-2 grow text-hc-fg-2">{access.selfHost.description}</p>
            <div className="mt-5">
              <ButtonLink href={GITHUB_URL} target="_blank" rel="noreferrer" variant="secondary">
                <BrandIcon mark={GITHUB_MARK} className="size-4 fill-current" />
                {access.selfHost.action}
                <ArrowUpRight className="rtl:-scale-x-100" aria-hidden="true" />
              </ButtonLink>
            </div>
          </article>
        </div>
      </div>
    </Section>
  );
}

/** Copies the address, and says so for a moment. Where the clipboard is refused it does nothing. */
function CopyAddress({ copy, copied }: { copy: string; copied: string }): ReactElement {
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!done) {
      return;
    }
    const timer = window.setTimeout(() => setDone(false), 2000);
    return (): void => window.clearTimeout(timer);
  }, [done]);

  const label = done ? copied : copy;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="hc-focus flex size-7 cursor-pointer items-center justify-center rounded-hc-sm text-hc-fg-3 transition-colors hover:bg-hc-neutral hover:text-hc-fg"
      onClick={() => {
        void navigator.clipboard?.writeText(ACCESS_REQUEST_EMAIL).then(
          () => setDone(true),
          () => undefined,
        );
      }}
    >
      {done ? (
        <Check className="size-4 text-hc-success" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
      <span aria-live="polite" className="sr-only">
        {done ? copied : ''}
      </span>
    </button>
  );
}
