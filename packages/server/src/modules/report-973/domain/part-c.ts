import { applyOverrides, computedCell } from './cells.js';
import {
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  partCBoxCellId,
  partCDescriptionCellId,
} from './form-layout.js';
import { hasTechnologyRegime } from './regime.js';
import { issue, type Form973Issue } from './rules.js';
import {
  PART_C_KINDS,
  type BenefitedAssetKind,
  type Form973Cell,
  type Form973CellOverrides,
  type Form973RegimeFamily,
} from './types.js';

/**
 * A benefited intangible asset (נכס מוטב) of a technological enterprise: what Part C names, and
 * what Part D measures the R&D of. The server module maps its `benefited_intangible_assets` rows
 * onto this shape.
 */
export interface BenefitedIntangibleAsset {
  id: string;
  /** The Part C box the asset ticks. */
  kind: BenefitedAssetKind;
  /** The free text of the box: the asset, product or product group. */
  description: string;
  /** `YYYY-MM-DD`: where Part D's cumulative R&D starts. */
  developmentStartDate: string;
  /** First tax year the asset is the enterprise's benefited asset, inclusive. */
  fromYear: number;
  /** Last tax year, inclusive; `null` = still in force. */
  toYear: number | null;
  /**
   * The regulation 5 election label: assets with the same label (trimmed, case-insensitive, see
   * `productGroupKey`) are one asset. `null` = none.
   */
  productGroup: string | null;
  /**
   * The opening balance of Part D (NIS): the R&D spent on this asset alone before the books start,
   * up to and including `openingAsOfYear`. 0 = none. The R&D several assets share goes on one of
   * them only; for pooled assets (one product group) Part D sums their openings.
   */
  openingQualifyingRd: number;
  openingTotalRd: number;
  /** The opening balance covers R&D up to and including this year; `null` = no opening balance. */
  openingAsOfYear: number | null;
}

export interface PartCInput {
  taxYear: number;
  /** The families of the regimes active in the year (see `regimeFamilies`). */
  regimes: readonly Form973RegimeFamily[];
  /** Every asset of the owner, whatever its years: the part picks the ones active in the year. */
  assets: readonly BenefitedIntangibleAsset[];
  /**
   * Cell overrides, already checked: use `checkOverrides` first (it normalises boolean-ish
   * checkbox text and drops invalid values), as `buildForm973` does.
   */
  overrides?: Form973CellOverrides;
}

export interface PartCResult {
  /**
   * Part C applies: a technological enterprise (PTE or SPTE) is active. For any other company the
   * whole part is crossed out on the form: it has no cells, an override of one of its cells is
   * ignored and no issue is raised.
   */
  applicable: boolean;
  /**
   * The cells of the four boxes, in print order (the checkbox and its description, box by box);
   * none when the part does not apply.
   */
  cells: Form973Cell[];
  /**
   * The assets active in the tax year, in the order given (empty when the part does not apply).
   * Part D works from these.
   */
  activeAssets: BenefitedIntangibleAsset[];
  issues: Form973Issue[];
}

/** An asset is active in a tax year from `fromYear` to `toYear`, both inclusive (`null` = open). */
export function isAssetActiveIn(asset: BenefitedIntangibleAsset, taxYear: number): boolean {
  return asset.fromYear <= taxYear && (asset.toYear === null || asset.toYear >= taxYear);
}

/** The assets active in a tax year, in the order given. */
export function activeAssetsOf(
  assets: readonly BenefitedIntangibleAsset[],
  taxYear: number,
): BenefitedIntangibleAsset[] {
  return assets.filter(asset => isAssetActiveIn(asset, taxYear));
}

function textOrNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/**
 * What decides that two assets are under one product group: the label, trimmed and compared
 * without regard to case. `null` for an asset with no group (blank counts as none). Part D pools
 * assets by this key.
 */
export function productGroupKey(
  asset: Pick<BenefitedIntangibleAsset, 'productGroup'>,
): string | null {
  const label = textOrNull(asset.productGroup);
  return label === null ? null : label.toLowerCase();
}

/** The calendar year of a `YYYY-MM-DD` date, or `null` when the text is not one. */
function yearOfDate(date: string): number | null {
  const year = /^(\d{4})-\d{2}-\d{2}$/.exec(date)?.[1];
  return year === undefined ? null : Number(year);
}

/**
 * The text of a box: the descriptions of its assets, `; ` apart. Assets under one product group
 * share one entry, `group: description, description`, since the election makes them one asset; an
 * asset with no group is its own entry. A description is written once however many assets repeat
 * it. `null` when the box has no assets.
 */
export function describeAssets(assets: readonly BenefitedIntangibleAsset[]): string | null {
  const entries: { group: string | null; descriptions: string[] }[] = [];
  for (const asset of assets) {
    const description = textOrNull(asset.description);
    if (description === null) {
      continue;
    }
    const group = textOrNull(asset.productGroup);
    const key = productGroupKey(asset);
    let entry =
      key === null
        ? undefined
        : entries.find(
            candidate => candidate.group !== null && candidate.group.toLowerCase() === key,
          );
    if (!entry) {
      // the label as first written names the entry
      entry = { group, descriptions: [] };
      entries.push(entry);
    }
    if (!entry.descriptions.includes(description)) {
      entry.descriptions.push(description);
    }
  }
  if (entries.length === 0) {
    return null;
  }
  return entries
    .map(entry =>
      entry.group === null
        ? entry.descriptions.join(', ')
        : `${entry.group}: ${entry.descriptions.join(', ')}`,
    )
    .join('; ');
}

/**
 * Whether the active assets are at most one asset as the form counts them: a single asset, or
 * several that all carry the same product group (a regulation 5 election treats them as one). No
 * assets is not "multiple".
 */
function isOneAssetOrGroup(active: readonly BenefitedIntangibleAsset[]): boolean {
  if (active.length <= 1) {
    return true;
  }
  const groups = new Set(active.map(productGroupKey));
  return groups.size === 1 && !groups.has(null);
}

/**
 * Builds the cells of Part C (field 18, the benefited intangible asset): four boxes, patent,
 * software, plant breeders' right and other know-how, each a checkbox with a free text.
 *
 * - A box is ticked when an asset of its kind is active in the tax year (`fromYear` to `toYear`),
 *   and its text is `describeAssets` of those assets. An unticked box has no text. Every cell is
 *   COMPUTED and can be overridden (`C.f18.<box>` and `C.f18.<box>.description`).
 * - The part applies to a technological enterprise (PTE or SPTE) only. For any other company the
 *   part is crossed out: no cells, no issue.
 * - `973.partC.noAsset` (WARNING): a technological enterprise has no active asset. The assets table
 *   is the source of Part D too, so overriding a box does not clear it.
 * - `973.partC.multipleAssets` (WARNING): more than one asset is active and they are not all under
 *   one product group (labels compared trimmed and without regard to case). The form then needs a
 *   per-asset annex, which is not produced yet.
 * - `973.partC.developmentNotStarted` (WARNING): an active asset's development starts after the
 *   tax year, so it cannot yet be the enterprise's benefited asset: the dates are likely wrong.
 */
export function buildPartC(input: PartCInput): PartCResult {
  const applicable = hasTechnologyRegime(input.regimes);
  const overrides = input.overrides ?? {};
  if (!applicable) {
    return { applicable, cells: [], activeAssets: [], issues: [] };
  }

  const activeAssets = activeAssetsOf(input.assets, input.taxYear);
  const cells = PART_C_KINDS.flatMap(kind => {
    const ofKind = activeAssets.filter(asset => asset.kind === kind);
    return [
      computedCell(partCBoxCellId(kind), ofKind.length > 0 ? CHECKBOX_CHECKED : CHECKBOX_UNCHECKED),
      computedCell(partCDescriptionCellId(kind), describeAssets(ofKind)),
    ];
  });

  const issues: Form973Issue[] = [];
  if (activeAssets.length === 0) {
    issues.push(
      issue(
        '973.partC.noAsset',
        `No benefited intangible asset is active in ${input.taxYear}, so no box of Part C is ticked and Part D has no asset to measure. Add the asset in the tax incentives section of the business.`,
        'C.assets',
      ),
    );
  } else if (!isOneAssetOrGroup(activeAssets)) {
    issues.push(
      issue(
        '973.partC.multipleAssets',
        `${activeAssets.length} benefited intangible assets are active in ${input.taxYear} and they are not all under one product group: the form needs a per-asset annex, which is not produced yet.`,
        'C.assets',
      ),
    );
  }

  for (const asset of activeAssets) {
    const startYear = yearOfDate(asset.developmentStartDate);
    if (startYear !== null && startYear > input.taxYear) {
      issues.push(
        issue(
          '973.partC.developmentNotStarted',
          `The benefited intangible asset "${asset.description}" is active in ${input.taxYear}, but its development starts on ${asset.developmentStartDate}, after that year: check its development start date and years.`,
          'C.assets',
        ),
      );
    }
  }

  return { applicable, cells: applyOverrides(cells, overrides), activeAssets, issues };
}
