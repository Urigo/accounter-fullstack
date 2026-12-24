import type { ReactElement, ReactNode } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { useLogin } from '../../hooks/use-login.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import { ButtonLink, Ltr, Tag } from './landing-ui.js';

export function LandingHero(): ReactElement {
  const login = useLogin();
  const { content } = useLandingContent();
  const { hero } = content;

  return (
    <section id="top" className="relative border-b border-hc-line bg-hc-canvas text-hc-fg">
      <div aria-hidden="true" className="hc-ruled absolute inset-0" />
      <div className="relative mx-auto w-full max-w-6xl px-4 pt-14 pb-16 sm:px-6 lg:pt-20 lg:pb-24">
        <div className="grid items-center gap-x-10 gap-y-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h1 className="font-hc-serif text-4xl leading-tight font-normal text-balance text-hc-fg sm:text-5xl lg:text-6xl rtl:font-medium rtl:lg:text-5xl">
              {hero.title}
            </h1>
            <p className="mt-6 max-w-xl font-hc-serif text-xl text-pretty text-hc-fg-2">
              {hero.subtitle}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href="#get-started" size="lg">
                {hero.requestAccess}
                <ArrowRight className="rtl:rotate-180" aria-hidden="true" />
              </ButtonLink>
              <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                {hero.seeHow}
              </ButtonLink>
            </div>

            {/* Who can sign in today, said where the visitor decides which button is theirs. */}
            <p className="hc-body-dense mt-5 text-hc-fg-2">
              {hero.accessNote}{' '}
              <button
                type="button"
                onClick={() => void login()}
                className="hc-focus cursor-pointer rounded-hc-xs font-medium text-hc-fg underline decoration-hc-accent-edge decoration-2 underline-offset-4"
              >
                {hero.login}
              </button>
            </p>
          </div>

          <div className="lg:col-span-5">
            <ExampleCharge />
          </div>
        </div>

        {/* The drawing above explains a charge; this is the same charge on the real screen. */}
        <LandingScreen name="charges" className="mt-14 lg:mt-20" />
      </div>
    </section>
  );
}

/**
 * The product in one picture: a charge is a bank transaction, the document that explains it and
 * the ledger records written from the two. It is drawn, not a screenshot, and says so; the figures
 * add up the way the ledger does (400 + 18% VAT).
 */
function ExampleCharge(): ReactElement {
  const { content } = useLandingContent();
  const { example } = content;

  return (
    <figure>
      <div className="rounded-hc-lg bg-hc-raised shadow-hc-panel">
        <div className="flex items-start justify-between gap-3 border-b border-hc-line px-5 py-4">
          <div>
            <p className="hc-heading text-hc-fg">{example.counterparty}</p>
            <p className="hc-body-dense mt-0.5 text-hc-fg-3">{example.date}</p>
          </div>
          <Tag tone="success">
            <Check className="size-3" aria-hidden="true" />
            {example.status}
          </Tag>
        </div>

        <dl>
          <Part label={example.transaction.label}>
            <Line text={example.transaction.source} amount={example.transaction.amount} />
          </Part>
          <Part label={example.document.label}>
            <Line text={example.document.source} amount={example.document.amount} />
          </Part>
          <Part label={example.ledger.label}>
            {example.ledger.rows.map(row => (
              <Line
                key={row.account}
                side={example.ledger[row.side]}
                text={row.account}
                amount={row.amount}
              />
            ))}
          </Part>
        </dl>

        <p className="hc-body-dense flex items-center gap-2 px-5 py-3 text-hc-fg-2">
          <Check className="size-4 shrink-0 text-hc-success" aria-hidden="true" />
          {example.vat}
        </p>
      </div>

      <figcaption className="hc-body-dense mt-3 text-hc-fg-3">
        {example.caption}. {content.exampleNote}
      </figcaption>
    </figure>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex gap-4 border-b border-hc-line-subtle px-5 py-3.5">
      <dt className="hc-overline w-16 shrink-0 pt-0.5 text-hc-fg-3">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-col gap-1.5">{children}</dd>
    </div>
  );
}

function Line({
  side,
  text,
  amount,
}: {
  side?: string;
  text: string;
  amount: string;
}): ReactElement {
  return (
    <span className="flex items-baseline justify-between gap-4">
      <span className="hc-body-dense min-w-0 text-hc-fg">
        {side ? <span className="inline-block w-12 text-hc-fg-3">{side}</span> : null}
        {text}
      </span>
      <Ltr className="hc-code shrink-0 text-hc-fg tabular-nums">{amount}</Ltr>
    </span>
  );
}
