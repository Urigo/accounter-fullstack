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
 * A rate in the direction of the conversion: "1 ₪ = 0.25 €" for shekels sold for euros. The API
 * gives every rate from the currency sold to the currency bought.
 */
export function formatConversionRate(rate: Rate): string {
  // eight significant digits: all a bank reports, without the noise of an inverted quote
  const value = Number(Number(rate.rate).toPrecision(8));
  return `1 ${currencyCodeToSymbol(rate.from)} = ${value} ${currencyCodeToSymbol(rate.to)}`;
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
              <bdi dir="ltr">{formatConversionRate(officialRate)}</bdi>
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
              <bdi dir="ltr">{formatConversionRate(eventRate)}</bdi>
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
              <bdi dir="ltr">{`${gap > 0 ? '+' : ''}${(gap * 100).toFixed(2)}%`}</bdi>
            </Badge>
          </div>
        </Card>
      )}
    </div>
  );
};
