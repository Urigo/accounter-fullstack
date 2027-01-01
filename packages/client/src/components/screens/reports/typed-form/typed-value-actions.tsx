import type { ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import type { FormEditing } from './editing-context.js';

/**
 * What a person can do about typed values the checks point at: confirm those whose figures changed
 * under them, and clear those that nothing uses.
 */
export function TypedValueActions({
  report: { changedCells, unusedCells },
  editing,
}: {
  report: {
    readonly changedCells: readonly { readonly cellId: string; readonly value: string }[];
    readonly unusedCells: readonly string[];
  };
  editing: FormEditing;
}): ReactElement {
  return (
    <>
      {changedCells.length > 0 && (
        <Button
          type="button"
          variant="outline"
          className="me-3 mt-3"
          disabled={editing.saving}
          data-testid="keep-changed"
          onClick={() =>
            // typing a value again stores it with the figure it now covers
            void editing.saveCells(changedCells.map(({ cellId, value }) => ({ cellId, value })))
          }
        >
          {t('Keep the typed values whose figures changed')}
        </Button>
      )}
      {unusedCells.length > 0 && (
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          disabled={editing.saving}
          data-testid="clear-unused"
          onClick={() =>
            void editing.saveCells(unusedCells.map(cellId => ({ cellId, value: null })))
          }
        >
          {t('Clear the typed values that are not used')}
        </Button>
      )}
    </>
  );
}
