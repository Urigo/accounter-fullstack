import {
  generate1214,
  Opcn1214Error,
  type GenerateResult,
  type Report1214Input,
} from '@accounter/opcn1214-generator';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { fileContentHash } from '../../reports/helpers/tax-form-signature.helper.js';
import type { TaxFormFile, TaxFormFileStamp } from '../../tax-forms/types.js';
import type { Report1214BuildResult } from '../types.js';

export type Generated1214File = TaxFormFile &
  Pick<GenerateResult, 'warnings'> & {
    omittedZeroCodes: GenerateResult['summary']['omittedZeroCodes'];
  };

function generateOn(input: Report1214Input, date: TimelessDateString): Generated1214File {
  const { bytes, fileName, warnings, summary } = generate1214(input, { today: () => date });
  return {
    bytes,
    fileName,
    stamp: { date, hash: fileContentHash(bytes) },
    warnings,
    omittedZeroCodes: summary.omittedZeroCodes,
  };
}

/**
 * The file for the tax authority; null while the form has errors. The file states the day it was
 * generated. A form that still gives `earlier`, an earlier file (of the draft, or the one that was
 * transmitted), when it is generated on that file's day gives that same file, byte for byte.
 */
export function generateReport1214File(
  { input, mappingIssues }: Pick<Report1214BuildResult, 'input' | 'mappingIssues'>,
  earlier: TaxFormFileStamp | null,
): Generated1214File | null {
  if (!input || mappingIssues.some(({ severity }) => severity === 'error')) {
    return null;
  }
  try {
    if (earlier) {
      const again = generateOn(input, earlier.date);
      if (again.stamp.hash === earlier.hash) {
        return again;
      }
    }
    return generateOn(input, todayTimelessDate());
  } catch (error) {
    if (error instanceof Opcn1214Error) {
      return null;
    }
    throw error;
  }
}
