import { useMemo, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils.js';
import { ROUTES } from '@/router/routes.js';
import { tokenizeDiscussionText } from './discussion-text-tokens.js';

type Props = {
  /** The message as stored: plain text with links and mention tokens. */
  text: string;
  /** The origin the app is served from; defaults to the current page's. */
  appOrigin?: string;
  className?: string;
};

const LINK_CLASS = 'text-hc-accent-fg underline underline-offset-2 hover:no-underline';

/**
 * The text of a discussion message: plain text, with its web links, charge links and mentions as
 * elements (design §4). The text is never read as HTML. A web link opens in a new tab without
 * access to this page; a charge link opens the charge in the app.
 */
export function DiscussionText({ text, appOrigin, className }: Props): ReactElement {
  const origin = appOrigin ?? globalThis.location?.origin ?? '';
  const tokens = useMemo(() => tokenizeDiscussionText(text, origin), [text, origin]);

  return (
    <p className={cn('whitespace-pre-wrap wrap-break-word', className)}>
      {tokens.map((token, index) => {
        switch (token.kind) {
          case 'text':
            return token.text;
          case 'link':
            return (
              <a
                key={index}
                href={token.href}
                target="_blank"
                rel="noopener noreferrer"
                className={LINK_CLASS}
                onClick={event => event.stopPropagation()}
              >
                {token.text}
              </a>
            );
          case 'charge':
            return (
              <Link
                key={index}
                to={ROUTES.CHARGES.DETAIL(token.chargeId)}
                className={LINK_CLASS}
                onClick={event => event.stopPropagation()}
              >
                {token.text}
              </Link>
            );
          case 'mention':
            return (
              <span
                key={index}
                data-mention={token.userId}
                className="font-medium text-hc-accent-fg"
              >
                @{token.name}
              </span>
            );
        }
      })}
    </p>
  );
}
