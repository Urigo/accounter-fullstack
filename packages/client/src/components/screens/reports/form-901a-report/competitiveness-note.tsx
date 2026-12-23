import type { ReactElement } from 'react';
import { CircleCheck, CircleHelp, CircleX } from 'lucide-react';
import { Form901aCompetitivenessFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { t } from '../../../../i18n/index.js';
import { formatFormPercent } from '../tax-form-print-kit/index.js';

// The only place the screen reads `Report901a.competitiveness`: its shape follows the server, and
// this fragment and component are all that change with it. It is not on the printed form.
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form901aCompetitiveness on Report901a {
    id
    competitiveness {
      id
      met
      sectorConditionComputed
      singleMarketCap {
        id
        met
        marketCode
        marketName
        sharePercent
        maxSharePercent
      }
      largeMarket {
        id
        met
        marketCode
        marketName
        sharePercent
        requiredSharePercent
      }
    }
  }
`;

type Props = {
  data: FragmentType<typeof Form901aCompetitivenessFragmentDoc>;
};

function Verdict({ met }: { met: boolean | null }): ReactElement {
  if (met === null) {
    return (
      <span className="flex items-center gap-1 font-medium text-amber-700">
        <CircleHelp className="size-4" aria-hidden /> {t('Undetermined')}
      </span>
    );
  }
  return met ? (
    <span className="flex items-center gap-1 font-medium text-green-700">
      <CircleCheck className="size-4" aria-hidden /> {t('Met')}
    </span>
  ) : (
    <span className="flex items-center gap-1 font-medium text-red-700">
      <CircleX className="size-4" aria-hidden /> {t('Not met')}
    </span>
  );
}

function MarketText({
  market,
  none,
}: {
  market: { marketName?: string | null; marketCode?: string | null; sharePercent?: number | null };
  none: string;
}): ReactElement {
  const name = market.marketName ?? market.marketCode;
  if (!name) {
    return <span>{none}</span>;
  }
  return (
    <>
      {/* a Hebrew name keeps its own direction inside the left-to-right page */}
      <bdi>{name}</bdi>
      {market.sharePercent != null && `, ${formatFormPercent(market.sharePercent)}`}
    </>
  );
}

/**
 * The competitiveness condition of s.18A(c)(1) as a summary card: overall, then each test with the
 * market it rests on. Screen only — the form does not carry it.
 */
export function CompetitivenessNote({ data }: Props): ReactElement {
  const { competitiveness } = getFragmentData(Form901aCompetitivenessFragmentDoc, data);
  const { singleMarketCap, largeMarket } = competitiveness;

  return (
    <section
      className="rounded-xl border bg-white p-4 text-sm shadow-sm print:hidden"
      data-testid="competitiveness-note"
    >
      <div className="mb-2 flex items-center justify-between gap-4">
        <h3 className="font-semibold">{t('Competitiveness (s.18A(c)(1))')}</h3>
        <Verdict met={competitiveness.met} />
      </div>
      <ul className="space-y-1.5">
        <li className="flex items-start justify-between gap-4" data-testid="single-market-cap">
          <span>
            {t('(b) At most {percent}% of the sales to any single market', {
              percent: singleMarketCap.maxSharePercent,
            })}
            <span className="block text-xs text-gray-500">
              {t('Largest market:')} <MarketText market={singleMarketCap} none={t('none')} />
            </span>
          </span>
          <Verdict met={singleMarketCap.met} />
        </li>
        <li className="flex items-start justify-between gap-4" data-testid="large-market">
          <span>
            {t(
              '(c) At least {percent}% of the sales to a market at or above the population threshold',
              {
                percent: largeMarket.requiredSharePercent,
              },
            )}
            <span className="block text-xs text-gray-500">
              {t('Largest such market:')} <MarketText market={largeMarket} none={t('none')} />
            </span>
          </span>
          <Verdict met={largeMarket.met} />
        </li>
      </ul>
      {!competitiveness.sectorConditionComputed && (
        <p className="mt-2 text-xs text-gray-500" data-testid="sector-condition-note">
          {t('Condition (a), the sector condition, is not computed: confirm it separately.')}
        </p>
      )}
    </section>
  );
}
