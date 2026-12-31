import type { ReactElement } from 'react';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { cn } from '../../../../lib/utils.js';
import type { StatementsChecks_statements$key } from '../../../../relay/__generated__/StatementsChecks_statements.graphql.js';
import { Badge } from '../../../ui/badge.js';
import { countFailedChecks, sortChecks, type CheckStatus } from './document-format.js';

const checksFragment = graphql`
  fragment StatementsChecks_statements on FinancialStatements {
    checks {
      key
      status
      message
      details
    }
  }
`;

function statusLook(status: CheckStatus): { label: string; badge: string; icon: ReactElement } {
  switch (status) {
    case 'PASS':
      return {
        label: t('Passed'),
        badge: 'border-green-300 bg-green-50 text-green-800',
        icon: <CircleCheck className="size-4" />,
      };
    case 'FAIL':
      return {
        label: t('Failed'),
        badge: 'border-red-300 bg-red-50 text-red-800',
        icon: <CircleAlert className="size-4" />,
      };
    case 'INFO':
      return {
        label: t('Info'),
        badge: 'border-blue-300 bg-blue-50 text-blue-800',
        icon: <Info className="size-4" />,
      };
  }
}

type Check = {
  readonly key: string;
  readonly status: CheckStatus;
  readonly message: string;
  readonly details: readonly string[];
};

/**
 * The checks of a document, what failed first: each with its outcome, the server's sentence and
 * what it names. The server writes them in English; they are shown in the interface language.
 * Shared by the documents that carry checks of this shape (the financial statements, the tax
 * adjustment document).
 */
export function ChecksList({
  checks,
  testId = 'statements-checks',
}: {
  checks: readonly Check[];
  testId?: string;
}): ReactElement {
  const failed = countFailedChecks(checks);

  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      <p
        className={failed > 0 ? 'font-medium text-red-700' : 'font-medium text-green-800'}
        data-testid="checks-summary"
      >
        {failed === 0
          ? t('All checks pass')
          : failed === 1
            ? t('1 check fails')
            : t('{count} checks fail', { count: failed })}
      </p>
      <ul className="flex flex-col divide-y rounded-xl border bg-white">
        {sortChecks(checks).map(check => {
          const look = statusLook(check.status);
          return (
            <li
              key={check.key}
              className="flex items-start gap-3 p-3"
              data-testid={`check-${check.key}`}
              data-status={check.status}
            >
              <Badge variant="outline" className={cn('w-20 shrink-0 justify-center', look.badge)}>
                {look.icon}
                {look.label}
              </Badge>
              <div className="flex flex-col gap-1">
                <p dir="auto">{serverText(check.message)}</p>
                {check.details.length > 0 && (
                  <ul className="list-disc ps-5 text-sm text-gray-600">
                    {check.details.map((detail, index) => {
                      const text = serverText(detail);
                      return (
                        // a translated text can start with a Latin name, which "auto" would go by
                        <li key={index} dir={text === detail ? 'auto' : undefined}>
                          {text}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The checks of a year's statements (see {@link ChecksList}). */
export function StatementsChecks({
  data,
}: {
  data: StatementsChecks_statements$key;
}): ReactElement {
  const { checks } = useFragment(checksFragment, data);
  return <ChecksList checks={checks} />;
}
