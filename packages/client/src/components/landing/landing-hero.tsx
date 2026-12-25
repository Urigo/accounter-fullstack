import type { ReactElement } from 'react';
import { useLogin } from '../../hooks/use-login.js';
import { Lede, PublicLinkButton } from '../public/primitives.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';

export function LandingHero(): ReactElement {
  const login = useLogin();
  const { content } = useLandingContent();
  const { hero } = content;

  return (
    <section id="top" data-pub-tone="paper">
      <div className="pub-container pt-8 pb-16 sm:pt-12 sm:pb-20 lg:pt-16 lg:pb-24">
        <div className="grid items-center gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <h1 className="pub-display text-[var(--pub-fg)]">
              <span className="block">{hero.titleLines[0]}</span>{' '}
              <span className="block">{hero.titleLines[1]}</span>
            </h1>

            <Lede className="pub-hero-lede mt-6">{hero.subtitle}</Lede>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <PublicLinkButton href="#get-started" className="pub-btn--lg">
                {hero.requestAccess}
              </PublicLinkButton>
              <a href="#how-it-works" className="pub-link text-sm font-semibold">
                {hero.seeHow}
              </a>
            </div>

            {/* Who can sign in today, said where the visitor decides which button is theirs. */}
            <p className="mt-6 max-w-[34rem] text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {hero.accessNote}{' '}
              <button
                type="button"
                onClick={() => void login()}
                className="cursor-pointer rounded-sm border-0 bg-transparent p-0 font-semibold text-[var(--pub-fg)] underline decoration-[var(--pub-accent)] decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[var(--pub-accent-fg)]"
              >
                {hero.login}
              </button>
            </p>

            <p className="mt-5 text-sm text-[var(--pub-fg-3)]">{hero.proof}</p>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <LandingScreen name="charges" />
          </div>
        </div>
      </div>
    </section>
  );
}
