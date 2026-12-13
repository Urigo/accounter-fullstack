import { applyOverrides, computedCell, finiteOrNull, formatFormDate, inputCell } from './cells.js';
import {
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  CHOICE_NO,
  CHOICE_REQUESTED,
  CHOICE_YES,
  PART_A_CELLS,
} from './form-layout.js';
import { hasPreferredRegime, hasSpteRegime, hasTechnologyRegime } from './regime.js';
import { issue, type Form973Issue } from './rules.js';
import type {
  Form973AreaInput,
  Form973Cell,
  Form973CellOverrides,
  Form973RegimeFamily,
} from './types.js';

/** Regulation 10 (the transitional provision) applied to tax years 2017 to 2021 only. */
export const REGULATION_10_LAST_YEAR = 2021;

/** Group revenue (NIS billions) from which a technological enterprise is a special one (field 6). */
export const SPTE_GROUP_REVENUE_THRESHOLD_BILLIONS = 10;

/** Who approved the enterprise (field 3). */
export type Form973ApprovalAuthority =
  'TAX_AUTHORITY' | 'INVESTMENT_AUTHORITY' | 'INNOVATION_AUTHORITY' | 'MANAGERS_APPROVAL';

/**
 * The authorities as the form lists them. `MANAGERS_APPROVAL` is named after the form text "אישור
 * מנהלים"; what it stands for is to confirm with the accountant.
 */
export const APPROVAL_AUTHORITY_LABELS: Readonly<Record<Form973ApprovalAuthority, string>> = {
  TAX_AUTHORITY: 'רשות המסים',
  INVESTMENT_AUTHORITY: 'הרשות להשקעות',
  INNOVATION_AUTHORITY: 'הרשות לחדשנות',
  MANAGERS_APPROVAL: 'אישור מנהלים',
};

export interface PartAIdentityInput {
  companyName: string | null;
  /** The 9-digit tax file number. */
  fileNumber: string | null;
  address: string | null;
  assessingOffice: string | null;
  /** `YYYY-MM-DD`; printed as `dd/mm/yyyy`. */
  incorporationDate: string | null;
}

export interface PartAApprovalInput {
  /**
   * `null` is unknown (the regime has no approval status recorded): field 3 is left blank and
   * `973.partA.approvalUnanswered` is raised. `NONE` is the explicit answer "no approval".
   */
  status: 'RECEIVED' | 'REQUESTED' | 'NONE' | null;
  authority: Form973ApprovalAuthority | null;
  // The approval date is data of the regime (it goes with the attached approval); the form does
  // not print it, so it is not an input here.
}

/**
 * What field 5 is derived from: the 901א result plus the profile's `competitive_enterprise
 * { indirect, directOverride }` answers.
 */
export interface PartACompetitiveInput {
  /** The 901א competitiveness result for direct exporters; `null` = undetermined. */
  direct901a: boolean | null;
  /** The profile's override of the 901א result ("ישיר"); `null` = none. It wins when set. */
  directOverride: boolean | null;
  /** The profile's answer "indirect exporter, s.18A(c)(2)" ("עקיף"); `null` = unanswered. */
  indirect: boolean | null;
}

export interface PartAInput {
  taxYear: number;
  /** The families of the regimes active in the year (see `regimeFamilies`). */
  regimes: readonly Form973RegimeFamily[];
  identity: PartAIdentityInput;
  /** Field 2, with the Area A share (percent, 0 to 100) of a distributed enterprise. */
  area: Form973AreaInput;
  approval: PartAApprovalInput;
  /** Field 4: the year of the venture-capital investment of at least NIS 8M; `null` = none. */
  vcInvestmentYear: number | null;
  competitive: PartACompetitiveInput;
  /** Field 6: the group's revenue, in NIS billions (the unit is not printed in the label). */
  groupRevenueBillions: number | null;
  /** Field 7 for tax years up to 2021: the profile answer. Ignored for later years. */
  regulation10Applied: boolean | null;
  /**
   * Cell overrides, already checked: use `checkOverrides` first (it normalises boolean-ish
   * checkbox text and drops invalid values), as `buildForm973` does.
   */
  overrides?: Form973CellOverrides;
}

export interface PartAResult {
  cells: Form973Cell[];
  issues: Form973Issue[];
}

const FILE_NUMBER_PATTERN = /^\d{9}$/;

function textOrNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

const checkbox = (checked: boolean): string => (checked ? CHECKBOX_CHECKED : CHECKBOX_UNCHECKED);

/**
 * Builds the cells of Part A (identity and status).
 *
 * - Fields 3 (approval), 4 (venture capital) and 6 (SPTE) are derived from the regime data. Field 6
 *   shows "כן" when a special technological regime is active, and carries the group revenue.
 * - Field 2 ticks both boxes for a distributed enterprise.
 * - Field 5: "ישיר" is `directOverride ?? direct901a`: a COMPUTED cell, or an INPUT cell when the
 *   profile overrides the 901א result. "עקיף" is the profile's answer (an INPUT cell, unticked when
 *   unanswered). Warnings: both ticked (field 5 is a choice), a preferred enterprise that is
 *   neither direct nor indirect (it must be competitive), and an undetermined direct result with
 *   no indirect answer.
 * - Field 3 is blank when the approval status is unknown (`null`), never "לא".
 * - Identity and approval checks (`identityMissing`, `fileNumberFormat`, `approvalUnanswered`,
 *   `approvalAuthorityMissing`) judge the final cell values, after overrides.
 * - Field 7 is "לא" for tax years after 2021, whatever the input says (regulation 10 ended with
 *   2021); up to 2021 it is the profile answer.
 *
 * Overrides replace a cell's value last, and the field 7 check looks at the final value.
 */
export function buildPartA(input: PartAInput): PartAResult {
  const issues: Form973Issue[] = [];
  const cells: Form973Cell[] = [];
  const { identity, regimes, area, approval, competitive } = input;

  // The title: "לשנת המס ____".
  cells.push(computedCell(PART_A_CELLS.taxYear, input.taxYear));

  // Identity.
  const identityCells: [string, string | null, string][] = [
    [PART_A_CELLS.companyName, textOrNull(identity.companyName), 'company name'],
    [PART_A_CELLS.fileNumber, textOrNull(identity.fileNumber), 'tax file number'],
    [PART_A_CELLS.address, textOrNull(identity.address), 'address'],
    [PART_A_CELLS.assessingOffice, textOrNull(identity.assessingOffice), 'assessment office'],
    [
      PART_A_CELLS.incorporationDate,
      identity.incorporationDate === null ? null : formatFormDate(identity.incorporationDate),
      'incorporation date',
    ],
  ];
  for (const [id, value] of identityCells) {
    cells.push(computedCell(id, value));
  }

  // Field 2: place of activity.
  const areaA = area.area === 'AREA_A' || area.area === 'DISTRIBUTED';
  const otherArea = area.area === 'OTHER' || area.area === 'DISTRIBUTED';
  cells.push(
    computedCell(PART_A_CELLS.areaA, checkbox(areaA)),
    computedCell(PART_A_CELLS.otherArea, checkbox(otherArea)),
  );
  if (area.area === null) {
    issues.push(
      issue(
        '973.partA.areaUnanswered',
        'No development area is stated, so neither box of field 2 is ticked.',
        PART_A_CELLS.areaA,
      ),
    );
  }
  if (area.area === 'DISTRIBUTED') {
    const share = area.areaAShare;
    if (typeof share === 'number') {
      if (!Number.isFinite(share) || share < 0 || share > 100) {
        issues.push(
          issue(
            '973.partA.distributedShareInvalid',
            `The Area A share ${share} of a distributed enterprise must be a percent from 0 to 100.`,
            PART_A_CELLS.areaA,
          ),
        );
      } else if (share === 0 || share === 100) {
        issues.push(
          issue(
            '973.partA.distributedShareDegenerate',
            `An Area A share of ${share}% means the enterprise is not really distributed: tick ${share === 100 ? 'Area A' : 'the other area'} only.`,
            PART_A_CELLS.areaA,
          ),
        );
      }
    }
  }

  // Field 3: approval.
  const received = approval.status === 'RECEIVED';
  // An authority outside the enum is no authority: the cell is blank, never "undefined".
  const authorityLabel =
    received && approval.authority && Object.hasOwn(APPROVAL_AUTHORITY_LABELS, approval.authority)
      ? APPROVAL_AUTHORITY_LABELS[approval.authority]
      : null;
  const approvalChoice =
    approval.status === 'RECEIVED'
      ? CHOICE_YES
      : approval.status === 'REQUESTED'
        ? CHOICE_REQUESTED
        : approval.status === 'NONE'
          ? CHOICE_NO
          : null;
  cells.push(
    computedCell(PART_A_CELLS.approvalStatus, approvalChoice),
    computedCell(PART_A_CELLS.approvalAuthority, authorityLabel ?? null),
  );

  // Field 4: venture capital.
  const vcYear = finiteOrNull(input.vcInvestmentYear);
  cells.push(
    computedCell(PART_A_CELLS.vcStatus, vcYear === null ? CHOICE_NO : CHOICE_YES),
    computedCell(PART_A_CELLS.vcYear, vcYear),
  );

  // Field 5: competitive enterprise. "ישיר" is the profile's override when there is one, else the
  // 901א result; "עקיף" is always the profile's answer.
  const directOverridden = competitive.directOverride !== null;
  const direct = competitive.directOverride ?? competitive.direct901a;
  const indirect = competitive.indirect;
  cells.push(
    directOverridden
      ? inputCell(PART_A_CELLS.competitiveDirect, checkbox(direct === true))
      : computedCell(PART_A_CELLS.competitiveDirect, checkbox(direct === true)),
    inputCell(PART_A_CELLS.competitiveIndirect, checkbox(indirect === true)),
  );
  if (direct === true && indirect === true) {
    issues.push(
      issue(
        '973.partA.competitiveBothTicked',
        'Both "ישיר" and "עקיף" of field 5 are true; the field is a choice of one.',
        PART_A_CELLS.competitiveDirect,
      ),
    );
  }
  if (hasPreferredRegime(regimes)) {
    if (direct === null && indirect !== true) {
      issues.push(
        issue(
          '973.partA.competitiveUnanswered',
          'The 901א competitiveness test is undetermined and no indirect-exporter answer was given, so field 5 is left empty.',
          PART_A_CELLS.competitiveDirect,
        ),
      );
    } else if (direct === false && indirect !== true) {
      issues.push(
        issue(
          '973.partA.competitiveNotMet',
          'A preferred enterprise must be a competitive enterprise, but the direct answer is "no" and the enterprise is not indirect.',
          PART_A_CELLS.competitiveDirect,
        ),
      );
    }
  }

  // Field 6: special technological enterprise and the group revenue.
  const spte = hasSpteRegime(regimes);
  const groupRevenue = finiteOrNull(input.groupRevenueBillions);
  cells.push(
    computedCell(PART_A_CELLS.spteStatus, spte ? CHOICE_YES : CHOICE_NO),
    spte
      ? inputCell(PART_A_CELLS.groupRevenue, groupRevenue)
      : computedCell(PART_A_CELLS.groupRevenue, null),
  );
  if (spte && groupRevenue === null) {
    issues.push(
      issue(
        '973.partA.spteGroupRevenueMissing',
        'A special preferred technological enterprise must state the group revenue in NIS billions.',
        PART_A_CELLS.groupRevenue,
      ),
    );
  } else if (
    spte &&
    groupRevenue !== null &&
    groupRevenue < SPTE_GROUP_REVENUE_THRESHOLD_BILLIONS
  ) {
    issues.push(
      issue(
        '973.partA.spteGroupRevenueThreshold',
        `The group revenue of NIS ${groupRevenue} billion is below the NIS ${SPTE_GROUP_REVENUE_THRESHOLD_BILLIONS} billion a special technological enterprise needs.`,
        PART_A_CELLS.groupRevenue,
      ),
    );
  } else if (
    hasTechnologyRegime(regimes) &&
    !spte &&
    groupRevenue !== null &&
    groupRevenue >= SPTE_GROUP_REVENUE_THRESHOLD_BILLIONS
  ) {
    issues.push(
      issue(
        '973.partA.spteGroupRevenueThreshold',
        `The group revenue of NIS ${groupRevenue} billion reaches NIS ${SPTE_GROUP_REVENUE_THRESHOLD_BILLIONS} billion, so the enterprise is a special one, but no special technological regime is active.`,
        PART_A_CELLS.spteStatus,
      ),
    );
  }

  // Field 7: regulation 10.
  const afterTransition = input.taxYear > REGULATION_10_LAST_YEAR;
  // Reported once, whether the profile flag, an override or both say "כן".
  let regulation10Reported = false;
  if (afterTransition) {
    cells.push(computedCell(PART_A_CELLS.regulation10, CHOICE_NO));
    if (input.regulation10Applied === true) {
      regulation10Reported = true;
      issues.push(
        issue(
          '973.partA.regulation10AfterTransition',
          `Regulation 10 applied to tax years up to ${REGULATION_10_LAST_YEAR} only; the profile answer "applied" for ${input.taxYear} was ignored and field 7 shows "לא".`,
          PART_A_CELLS.regulation10,
        ),
      );
    }
  } else if (input.regulation10Applied === null) {
    cells.push(inputCell(PART_A_CELLS.regulation10, null));
    issues.push(
      issue(
        '973.partA.regulation10Unanswered',
        `Field 7 is a per-year answer for ${input.taxYear} and has none.`,
        PART_A_CELLS.regulation10,
      ),
    );
  } else {
    cells.push(
      inputCell(PART_A_CELLS.regulation10, input.regulation10Applied ? CHOICE_YES : CHOICE_NO),
    );
  }

  const finalCells = applyOverrides(cells, input.overrides ?? {});
  const finalValue = (id: string) => finalCells.find(cell => cell.id === id)?.value ?? null;
  const isBlank = (value: unknown) => value === null || String(value).trim() === '';

  // Identity and approval checks judge the final values: an override that fills a blank cell (or
  // empties a filled one) is what counts.
  for (const [id, , name] of identityCells) {
    if (isBlank(finalValue(id))) {
      issues.push(issue('973.partA.identityMissing', `The ${name} is blank.`, id));
    }
  }
  const finalFileNumber = finalValue(PART_A_CELLS.fileNumber);
  if (!isBlank(finalFileNumber) && !FILE_NUMBER_PATTERN.test(String(finalFileNumber).trim())) {
    issues.push(
      issue(
        '973.partA.fileNumberFormat',
        `The tax file number "${finalFileNumber}" is not 9 digits.`,
        PART_A_CELLS.fileNumber,
      ),
    );
  }
  // An unknown status is never printed as "לא": the cell stays blank until a person answers it.
  if (isBlank(finalValue(PART_A_CELLS.approvalStatus))) {
    issues.push(
      issue(
        '973.partA.approvalUnanswered',
        'The approval status of the enterprise is not recorded, so field 3 is left blank. Record the approval status on the regime, or override the cell.',
        PART_A_CELLS.approvalStatus,
      ),
    );
  }
  if (
    finalValue(PART_A_CELLS.approvalStatus) === CHOICE_YES &&
    isBlank(finalValue(PART_A_CELLS.approvalAuthority))
  ) {
    issues.push(
      issue(
        '973.partA.approvalAuthorityMissing',
        'The approval was received, but no known approving authority is stated for field 3.',
        PART_A_CELLS.approvalAuthority,
      ),
    );
  }

  // An override can still put "כן" in field 7 after the transition years.
  const field7 = finalCells.find(cell => cell.id === PART_A_CELLS.regulation10);
  if (
    afterTransition &&
    !regulation10Reported &&
    field7?.source === 'OVERRIDE' &&
    field7.value === CHOICE_YES
  ) {
    issues.push(
      issue(
        '973.partA.regulation10AfterTransition',
        `Field 7 is overridden to "כן", but regulation 10 applied to tax years up to ${REGULATION_10_LAST_YEAR} only.`,
        PART_A_CELLS.regulation10,
      ),
    );
  }

  return { cells: finalCells, issues };
}
