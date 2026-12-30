import type { ReactElement, ReactNode } from 'react';
import { Blank } from './sheet.js';

/** A line to write on, or one already filled in, with its caption under it */
export function SignatureLine({
  label,
  children,
}: {
  label: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div>
      {children ? (
        <span className="block border-b border-gray-900 font-semibold">
          <bdi>{children}</bdi>
        </span>
      ) : (
        <Blank className="w-full" />
      )}
      <div className="text-[7.5px]">{label}</div>
    </div>
  );
}
