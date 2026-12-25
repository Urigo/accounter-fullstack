import type { ReactElement } from 'react';
import { ACCESS_REQUEST_EMAIL } from '@/lib/access-request.js';
import { BrandIcon, GITHUB_MARK } from './landing-brand-icons.js';
import { GITHUB_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { Ltr } from './landing-ui.js';

const GUILD_URL = 'https://the-guild.dev';

/** A compact footer: everything a visitor needs, nothing that repeats the page as decoration. */
export function LandingFooter(): ReactElement {
  const { content } = useLandingContent();
  const { footer } = content;
  const linkClass =
    'inline-flex min-h-11 items-center gap-2 rounded-md text-sm text-[var(--pub-fg-2)] no-underline transition-colors hover:text-[var(--pub-fg)]';

  return (
    <footer data-pub-tone="ink" className="border-t border-[var(--pub-line)]">
      <div className="pub-container py-12 lg:py-16">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-sm">
            <a
              href="#top"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-lg no-underline"
            >
              <img
                src="/icons/accounter-logo.svg"
                alt=""
                className="size-7 invert"
                width={28}
                height={28}
              />
              <span className="text-[1.0625rem] font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
                Accounter
              </span>
            </a>
            <p className="mt-3 text-sm leading-relaxed text-[var(--pub-fg-2)]">{footer.tagline}</p>
          </div>

          <nav className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <a href={`mailto:${ACCESS_REQUEST_EMAIL}`} className={linkClass}>
              <Ltr>{ACCESS_REQUEST_EMAIL}</Ltr>
            </a>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={linkClass}>
              <BrandIcon mark={GITHUB_MARK} className="size-4 fill-current" />
              GitHub
            </a>
            <a href={GUILD_URL} target="_blank" rel="noreferrer" className={linkClass}>
              {footer.maintainedBy}
              {/* The mark is white, at home on the ink footer. */}
              <img
                src="/icons/guild-logo.svg"
                alt="The Guild"
                className="size-5"
                width={20}
                height={20}
              />
            </a>
            <a href="#faq" className={linkClass}>
              {footer.faqLink}
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
