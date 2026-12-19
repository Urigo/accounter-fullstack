import type { ReactElement } from 'react';
import { ArrowRight } from 'lucide-react';
import { BrandIcon, GITHUB_MARK } from './landing-brand-icons.js';
import { GITHUB_URL, REQUEST_ACCESS_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { ButtonLink } from './landing-ui.js';

const GUILD_URL = 'https://the-guild.dev';

export function LandingFooter(): ReactElement {
  const { content } = useLandingContent();
  const { footer } = content;

  return (
    <footer data-theme="dark" className="bg-hc-canvas text-hc-fg">
      <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
        <div className="max-w-3xl">
          <h2 className="font-hc-serif text-4xl leading-tight font-normal text-balance sm:text-5xl rtl:font-medium">
            {footer.title}
          </h2>
          <p className="mt-4 font-hc-serif text-lg text-pretty text-hc-fg-2">
            {footer.description}
          </p>
          <ButtonLink href={REQUEST_ACCESS_URL} size="lg" className="mt-8">
            {footer.requestAccess}
            <ArrowRight className="rtl:rotate-180" />
          </ButtonLink>
        </div>

        <div className="mt-16 flex flex-col gap-4 border-t border-hc-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <img src="/icons/accounter-logo.svg" alt="" className="size-5 invert" />
            <span className="font-hc-serif text-lg">Accounter</span>
          </div>
          <div className="flex items-center gap-6 text-hc-fg-2">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="hc-focus rounded-hc-sm transition-colors hover:text-hc-fg"
            >
              <BrandIcon mark={GITHUB_MARK} className="size-5 fill-current" />
            </a>
            <a
              href={GUILD_URL}
              target="_blank"
              rel="noreferrer"
              className="hc-focus hc-body-dense flex items-center gap-2 rounded-hc-sm transition-colors hover:text-hc-fg"
            >
              {footer.maintainedBy}
              {/* The mark is white already, so it sits on the dark footer as-is. */}
              <img src="/icons/guild-logo.svg" alt="The Guild" className="size-5" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
