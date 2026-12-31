import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunRecord } from '../../shared/types.js';
import { errorMessage, getHistory } from './api.js';

export type HistoryState = {
  /** The latest run first. Null until it is read for the first time. */
  records: RunRecord[] | null;
  /** Whether runs are kept after this session. */
  persisted: boolean;
  error: string | null;
  reload: () => void;
};

/** The runs the app remembers, read again whenever `version` changes. */
export function useHistory(version: unknown): HistoryState {
  const [state, setState] = useState<Omit<HistoryState, 'reload'>>({
    records: null,
    persisted: true,
    error: null,
  });
  const latest = useRef(0);

  const reload = useCallback(() => {
    const reading = ++latest.current;
    getHistory()
      .then(({ records, persisted }) => {
        if (reading !== latest.current) return;
        setState({
          records: records.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt)),
          persisted,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (reading !== latest.current) return;
        const message = errorMessage(error, 'Could not read the run history.');
        setState(previous => ({ ...previous, error: message }));
      });
  }, []);

  useEffect(() => {
    reload();
    return () => {
      latest.current += 1;
    };
  }, [reload, version]);

  return { ...state, reload };
}
