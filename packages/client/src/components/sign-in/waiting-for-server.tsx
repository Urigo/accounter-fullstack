import { useEffect, useState, type ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';

/** How long the server has to answer before the page says why that can take a while. */
const SLOW_ANSWER_MS = 4000;

/**
 * The loader. A server that nobody has used for a while can be asleep, and starts only when it is
 * asked. The page says so after a few seconds, or it looks stuck.
 */
export function WaitingForServer(): ReactElement {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_ANSWER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="space-y-6 text-center">
      <AccounterSpinner className="mx-auto" />
      <p aria-live="polite" className="text-balance text-sm text-muted-foreground">
        {isSlow
          ? t(
              'The server has not answered yet. It may be starting up, which can take a minute or two.',
            )
          : null}
      </p>
    </div>
  );
}
