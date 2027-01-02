import type { ReactElement } from 'react';
import { formatIls } from '../../helpers/payroll.js';

/** An amount in shekels, left to right in both languages; a dash when there is none. */
export function Amount({ value }: { value: number | null | undefined }): ReactElement {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {formatIls(value)}
    </bdi>
  );
}
