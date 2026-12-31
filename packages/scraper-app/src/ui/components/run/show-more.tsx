import { useState, type ReactElement } from 'react';
import { Button } from '../accounter.js';

/** The first rows of a list that can be long, and a button for the rest. */
export function useFirst<Row>(
  rows: readonly Row[],
  count: number,
): { shown: readonly Row[]; more: ReactElement | null } {
  const [all, setAll] = useState(false);
  // A list barely longer than the limit is shown whole: the button would take as much room.
  const fits = rows.length <= count + 2;
  return {
    shown: all || fits ? rows : rows.slice(0, count),
    more: fits ? null : (
      <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(a => !a)}>
        {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString('en-US')}`}
      </Button>
    ),
  };
}
