import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { YearEndChargeInfoQuery } from '../../../relay/__generated__/YearEndChargeInfoQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccordionContent, AccordionItem, AccordionTrigger } from '../../ui/accordion.js';
import {
  CHARGE_EXPLANATIONS,
  ChargeExplanationSection,
  identifyYearEndCharge,
  useYearEndChargesContext,
  YEAR_END_CHARGE_LABELS,
} from '../year-end-charge-explanations.js';

const yearEndChargeInfoQuery = graphql`
  query YearEndChargeInfoQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ownerId
      userDescription
      minEventDate
      taxCategory {
        id
      }
    }
  }
`;

/**
 * The year a year-end charge covers: the 4-digit year its generated description carries (the
 * server reads it from there too), else the year of its earliest event
 */
export function yearOfYearEndCharge(
  userDescription: string | null | undefined,
  minEventDate: string | null | undefined,
): number | null {
  const fromDescription = userDescription?.match(/\b(\d{4})\b/)?.[1];
  if (fromDescription) {
    return Number(fromDescription);
  }
  const fromDate = minEventDate?.match(/^(\d{4})-/)?.[1];
  return fromDate ? Number(fromDate) : null;
}

/**
 * An accordion section of a financial charge's details that explains how its ledger is calculated,
 * when the charge is one of the year-end charges (revaluation, tax expenses, depreciation, ...).
 * Renders nothing for any other financial charge. Fetches what it needs by the charge's id, so it
 * works in the urql and the Relay expansions alike.
 */
export function YearEndChargeInfo({ chargeId }: { chargeId: string }): ReactElement | null {
  const [{ data }] = useSectionQuery<YearEndChargeInfoQuery>(yearEndChargeInfoQuery, { chargeId });
  const charge = data?.charge;
  const { adminContext } = useYearEndChargesContext(charge?.ownerId);

  const kind = identifyYearEndCharge(charge?.taxCategory?.id, adminContext);
  const year = charge ? yearOfYearEndCharge(charge.userDescription, charge.minEventDate) : null;
  if (!charge || !kind || !year) {
    return null;
  }

  return (
    <AccordionItem value="yearEndCharge">
      <AccordionTrigger>
        {t('How this charge is calculated ({label})', { label: YEAR_END_CHARGE_LABELS[kind] })}
      </AccordionTrigger>
      <AccordionContent>
        <ChargeExplanationSection
          className="px-2"
          explanation={CHARGE_EXPLANATIONS[kind]({
            ownerId: charge.ownerId,
            year,
            adminContext,
          })}
        />
      </AccordionContent>
    </AccordionItem>
  );
}
