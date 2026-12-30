import type { Form1322 } from './form-1322.helper.js';
import type { Form1325Row } from './form-1325.helper.js';
import { partsOfCellId, type ReplacedValue, type TypedCell } from './report-1322-cells.helper.js';

/*
 * How the checks of forms 1322 and 1325 name a line, a form, a cell and a value. The functions
 * that return words start with `describe`, by which the client's test finds them and asks for
 * their Hebrew.
 */

/** A line of form 1325: two lines of a sale differ in their purchase */
export const describeLine = ({
  security,
  purchaseDate,
  saleDate,
}: Pick<Form1325Row, 'security' | 'purchaseDate' | 'saleDate'>) =>
  purchaseDate == null
    ? `${security}, sold ${saleDate}`
    : `${security}, bought ${purchaseDate}, sold ${saleDate}`;

/** A form 1322 by its key: the kind of sales it is of */
export function describeForm(key: string): string {
  switch (key) {
    case 'LOCAL-WITHHELD':
      return 'Form 1322 of assets in Israel, tax withheld';
    case 'LOCAL-H1':
      return 'Form 1322 of assets in Israel, January to June';
    case 'LOCAL-H2':
      return 'Form 1322 of assets in Israel, July to December';
    case 'FOREIGN-WITHHELD':
      return 'Form 1322 of assets abroad, tax withheld';
    case 'FOREIGN-H1':
      return 'Form 1322 of assets abroad, January to June';
    case 'FOREIGN-H2':
      return 'Form 1322 of assets abroad, July to December';
    default:
      return key;
  }
}

/** A cell, as it stands in a sentence. Only cells that are computed can be asked for */
function describeCell(cellId: string): string {
  const { field } = partsOfCellId(cellId);
  switch (field) {
    case 'purchaseDate':
      return 'the day of purchase';
    case 'originalPrice':
      return 'the original price';
    case 'indexRatio':
      return 'the index ratio';
    case 'consideration':
      return 'the consideration';
    case 'realGain':
      return 'the real gain';
    case 'loss':
      return 'the loss';
    case 'withheld':
      return 'whether tax was withheld';
    case 'foreignAsset':
      return 'whether the security is foreign';
    case 'lossesCarriedForward':
      return 'the losses carried forward';
    default:
      return `field ${field}`;
  }
}

/** A stored value of a cell, as it stands in a sentence */
function describeValue(value: string | null): string {
  switch (value) {
    case null:
      return 'an unknown value';
    case 'true':
      return 'yes';
    case 'false':
      return 'no';
    default:
      return value;
  }
}

/** A line with no index ratio, as the index table does not reach its days */
export const describeNoIndex = (line: Parameters<typeof describeLine>[0]) =>
  `${describeLine(line)}: Accounter has no price index for the purchase or the sale`;

/** A line linked by an older index, as the ones of these months (YYYY-MM) are not in Accounter */
export const describeOldIndex = (
  line: Parameters<typeof describeLine>[0],
  missingMonths: readonly string[],
) => `${describeLine(line)}: the index of ${missingMonths.join(', ')} is missing`;

/** A form whose typed gain is not the total of its lines */
export const describeGainTotal = (form: Pick<Form1322, 'key' | 'gain' | 'totalRealGain'>) =>
  `${describeForm(form.key)}: field 13 is ${form.gain}, and the gains of its lines come to ${form.totalRealGain}`;

/** A typed value whose cell comes to something else than when it was typed */
export function describeChange(
  place: string,
  { cellId, typed, now }: { cellId: string; typed: TypedCell; now: ReplacedValue },
): string {
  const cell = describeCell(cellId);
  const value = describeValue(typed.value);
  const was = describeValue(typed.replaced.computed);
  const is = describeValue(now.computed);
  const [unitsThen, unitsNow] = [typed.replaced.quantity, now.quantity];
  return unitsThen != null && unitsNow != null && unitsThen !== unitsNow
    ? `${place}: ${cell} was typed as ${value} over ${was} for ${unitsThen} units, and now comes to ${is} for ${unitsNow} units`
    : `${place}: ${cell} was typed as ${value} over ${was}, and now comes to ${is}`;
}
