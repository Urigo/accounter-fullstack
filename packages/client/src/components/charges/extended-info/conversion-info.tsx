import type { ReactElement } from 'react';
import { ConversionChargeInfoFragmentDoc, type Currency } from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { currencyCodeToSymbol } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { Badge } from '../../ui/badge.js';
import { Card } from '../../ui/card.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ConversionChargeInfo on Charge {
    id
    __typename
    ... on ConversionCharge {
      eventRate {
        from
        to
        rate
      }
      officialRate {
        from
        to
        rate
      }
    }
  }
`;

type Rate = { from: Currency; to: Currency; rate: number };

/**
 * How far the bank's rate is from the official one, as a fraction (0.04 is 4%).
 * Positive: the bank gave more of the target currency per unit than the official rate.
 * Null when either rate is missing or the two are not for the same currency pair.
 */
export function conversionRateGap(
  eventRate: Rate | null | undefined,
  officialRate: Rate | null | undefined,
): number | null {
  if (!eventRate || !officialRate) {
    return null;
  }
  const event = Number(eventRate.rate);
  let official = Number(officialRate.rate);
  if (eventRate.from === officialRate.to && eventRate.to === officialRate.from) {
    official = 1 / official;
  } else if (eventRate.from !== officialRate.from || eventRate.to !== officialRate.to) {
    return null;
  }
  if (!Number.isFinite(event) || !Number.isFinite(official) || event === 0 || official === 0) {
    return null;
  }
  return event / official - 1;
}

/**
 * A rate as people read it: "1 € = 3.75 ₪". The API gives every rate from the currency sold to the
 * currency bought, so buying a stronger currency gives a number below one ("1 ₪ = 0.2667 €");
 * `inverted` shows the same rate the other way round.
 */
export function formatConversionRate(rate: Rate, inverted: boolean): string {
  const value = Number(rate.rate);
  const [from, to, shown] = inverted
    ? [rate.to, rate.from, 1 / value]
    : [rate.from, rate.to, value];
  // eight significant digits: all a bank reports, without the noise of inverting twice
  return `1 ${currencyCodeToSymbol(from)} = ${Number(shown.toPrecision(8))} ${currencyCodeToSymbol(to)}`;
}

/**
 * Whether to show a charge's rates inverted: when a unit of the currency sold is worth less than
 * a unit of the currency bought. Both rates follow the same one (the official, else the bank's),
 * so they always read the same way round.
 */
export function showRatesInverted(
  eventRate: Rate | null | undefined,
  officialRate: Rate | null | undefined,
): boolean {
  const value = Number((officialRate ?? eventRate)?.rate);
  return Number.isFinite(value) && value > 0 && value < 1;
}

type Props = {
  chargeProps: FragmentType<typeof ConversionChargeInfoFragmentDoc>;
};

export const ConversionInfo = ({ chargeProps }: Props): ReactElement => {
  const charge = getFragmentData(ConversionChargeInfoFragmentDoc, chargeProps);
  if (charge.__typename !== 'ConversionCharge') {
    // oxlint-disable-next-line react/jsx-no-useless-fragment
    return <></>;
  }

  const { eventRate, officialRate } = charge;
  const gap = conversionRateGap(eventRate, officialRate);
  const inverted = showRatesInverted(eventRate, officialRate);
  return (
    // Mantine's `Grid justify="center"` with `Grid.Col span="content"`: content-width
    // columns, centred. That is a centred flex row, not a 12-column grid.
    <div className="flex flex-wrap justify-center gap-4">
      {officialRate && (
        <Card className="p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium">{t('Official Conversion Rate')}</div>
            {/* Mantine's `variant="light"` badge was a tinted fill with matching text. */}
            <Badge variant="secondary" className="bg-green-100 text-green-800">
              {formatConversionRate(officialRate, inverted)}
            </Badge>
          </div>
        </Card>
      )}
      {eventRate && (
        <Card className="p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium">{t('Bank Conversion Rate')}</div>
            {/* Mantine's `variant="light"` badge was a tinted fill with matching text. */}
            <Badge variant="secondary" className="bg-green-100 text-green-800">
              {formatConversionRate(eventRate, inverted)}
            </Badge>
          </div>
        </Card>
      )}
      {gap !== null && (
        <Card className="p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium">{t('Difference from Official')}</div>
            <Badge
              variant="secondary"
              className={
                Math.abs(gap) > 0.02 ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'
              }
            >
              {`${gap > 0 ? '+' : ''}${(gap * 100).toFixed(2)}%`}
            </Badge>
          </div>
        </Card>
      )}
    </div>
  );
};
