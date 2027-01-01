import { useCallback, type ReactElement } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { SecuritiesFairValueChargeStatusFieldsFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { useRegenerateLedgerRecords } from '../../hooks/use-regenerate-ledger-records.js';
import { t } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { ROUTES } from '../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Button } from '../ui/button.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment SecuritiesFairValueChargeStatusFields on SecuritiesFairValueChargeStatus {
    id
    upToDate
    estimate
    final
    addedSecurities
    removedSecurities
    changedSecurities
    otherChanges
    missingPrices {
      id
      name
      reason
    }
    issues
    locked
  }
`;

type Props = {
  status: FragmentType<typeof SecuritiesFairValueChargeStatusFieldsFragmentDoc>;
  chargeId: string;
  year: number;
  /** Called once the charge's ledger was regenerated, to read its status again */
  onRegenerated?: () => void;
  /** Hide the link to the year-end prices screen (when shown on that screen) */
  hidePricesLink?: boolean;
};

/**
 * Says why a booked securities fair value charge is not final: it no longer matches the current
 * holdings and 31/12 prices (with what changed), or some holdings have no 31/12 price and are left
 * out, or the year has not ended and it is an estimate. Offers to regenerate the charge's ledger unless the year is locked. Shows nothing when the
 * charge is final.
 */
export function SecuritiesFairValueChargeStatusAlert({
  status: statusProp,
  chargeId,
  year,
  onRegenerated,
  hidePricesLink = false,
}: Props): ReactElement | null {
  const status = getFragmentData(SecuritiesFairValueChargeStatusFieldsFragmentDoc, statusProp);
  const { regenerateLedgerRecords, fetching: regenerating } = useRegenerateLedgerRecords();

  const regenerate = useCallback(async () => {
    const results = await regenerateLedgerRecords([chargeId]);
    if (results) {
      onRegenerated?.();
    }
  }, [chargeId, onRegenerated, regenerateLedgerRecords]);

  if (status.final) {
    return null;
  }

  // security names are data: listed as they are, not translated
  const changes: string[] = [];
  if (status.addedSecurities.length > 0) {
    changes.push(t('Not booked yet: {names}', { names: status.addedSecurities.join(', ') }));
  }
  if (status.removedSecurities.length > 0) {
    changes.push(
      t('Booked but no longer measured: {names}', { names: status.removedSecurities.join(', ') }),
    );
  }
  if (status.changedSecurities.length > 0) {
    changes.push(
      t('Booked at another price, units or cost: {names}', {
        names: status.changedSecurities.join(', '),
      }),
    );
  }
  if (status.otherChanges) {
    changes.push(t("Other records of the charge's ledger differ"));
  }
  const missingCount = status.missingPrices.length;

  return (
    <Alert variant={status.upToDate ? 'default' : 'destructive'}>
      <TriangleAlert className="size-4" />
      <AlertTitle>
        {status.upToDate
          ? t('The {year} securities fair value charge is not final', { year })
          : t('The {year} securities fair value charge is out of date', { year })}
      </AlertTitle>
      <AlertDescription>
        <div className="flex flex-col gap-2">
          {status.estimate && (
            <p>
              {t(
                'It is an estimate: {year} has not ended, so the latest known prices and exchange rates are used. Regenerate it after the year ends.',
                { year },
              )}
            </p>
          )}
          {!status.upToDate && (
            <div>
              <p>
                {t(
                  'The holdings or 31/12 prices changed since the charge was generated, so its ledger no longer matches them.',
                )}
              </p>
              {changes.length > 0 && (
                <ul className="list-disc ps-5">
                  {changes.map(change => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {missingCount > 0 && (
            <div>
              <p>
                {missingCount === 1
                  ? t('1 holding has no 31/12 price and is left out of the charge:')
                  : t('{count} holdings have no 31/12 price and are left out of the charge:', {
                      count: missingCount,
                    })}
              </p>
              <ul className="list-disc ps-5">
                {status.missingPrices.map(missing => (
                  <li key={missing.id}>
                    <span className="font-medium">{missing.name}</span>:{' '}
                    {serverText(missing.reason)}
                  </li>
                ))}
              </ul>
              {!hidePricesLink && (
                <Link
                  to={ROUTES.SECURITIES_YEAR_END_PRICES(year)}
                  className="underline hover:no-underline"
                >
                  {t('Set the {year} year-end prices', { year })}
                </Link>
              )}
            </div>
          )}
          {status.issues.length > 0 && (
            <div>
              <p>{t('Other holdings cannot be measured:')}</p>
              <ul className="list-disc ps-5">
                {status.issues.map(issue => (
                  <li key={issue}>{serverText(issue)}</li>
                ))}
              </ul>
            </div>
          )}
          {!status.upToDate &&
            (status.locked ? (
              <p>
                {t(
                  'The year is locked, so the charge can no longer be regenerated. Unlock the ledger to bring it up to date.',
                )}
              </p>
            ) : (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={regenerating}
                  onClick={regenerate}
                >
                  <RefreshCw className="size-4" />
                  {t('Regenerate the charge')}
                </Button>
              </div>
            ))}
        </div>
      </AlertDescription>
    </Alert>
  );
}
