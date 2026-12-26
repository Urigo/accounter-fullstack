import type { CSSProperties, ReactElement } from 'react';
import { useLogin } from '../../hooks/use-login.js';
import { Lede, PublicLinkButton } from '../public/primitives.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';

export function LandingHero(): ReactElement {
  const login = useLogin();
  const { content } = useLandingContent();
  const { hero } = content;

  return (
    <section id="top" data-pub-tone="mist" className="pub-hero-wash">
      <div className="pub-container pt-12 pb-16 text-center sm:pt-16 lg:pt-20 lg:pb-24">
        <h1 className="pub-display mx-auto max-w-[68rem] text-[var(--pub-fg)]">
          <span className="pub-line-mask block">
            <span className="pub-hero-rise block" style={{ '--d': '1100ms' } as CSSProperties}>
              {hero.titleLines[0]}
            </span>
          </span>{' '}
          <span className="pub-line-mask block">
            <span className="pub-hero-rise block" style={{ '--d': '1180ms' } as CSSProperties}>
              {hero.titleLines[1]}
            </span>
          </span>
        </h1>

        <div className="pub-hero-fade" style={{ '--d': '1300ms' } as CSSProperties}>
          <Lede className="mx-auto mt-6 max-w-[38rem]">{hero.subtitle}</Lede>
        </div>

        <div
          className="pub-hero-fade mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-6"
          style={{ '--d': '1420ms' } as CSSProperties}
        >
          <PublicLinkButton href="#get-started" className="pub-btn--lg w-full sm:w-auto">
            {hero.requestAccess}
          </PublicLinkButton>
          <a href="#how-it-works" className="pub-link text-sm font-semibold">
            {hero.seeHow}
          </a>
        </div>

        {/* Who can sign in today, said where the visitor decides which button is theirs. */}
        <p
          className="pub-hero-fade mx-auto mt-6 max-w-[34rem] text-sm leading-relaxed text-[var(--pub-fg-2)]"
          style={{ '--d': '1520ms' } as CSSProperties}
        >
          {hero.accessNote}{' '}
          <button
            type="button"
            onClick={() => void login()}
            className="cursor-pointer rounded-sm border-0 bg-transparent p-0 font-semibold text-[var(--pub-fg)] underline decoration-[var(--pub-accent)] decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[var(--pub-accent-fg)]"
          >
            {hero.login}
          </button>
        </p>

        <p
          className="pub-hero-fade mt-4 text-sm text-[var(--pub-fg-3)]"
          style={{ '--d': '1600ms' } as CSSProperties}
        >
          {hero.proof}
        </p>

        <div className="pub-hero-shot relative mx-auto mt-12 max-w-6xl sm:mt-14">
          <LandingScreen name="charges" centered />
        </div>
      </div>
    </section>
  );
}
