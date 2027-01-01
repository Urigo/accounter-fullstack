import { createChangeSignal } from '../lib/change-signal.js';

/**
 * For what says which contracts need attention or are still to be billed (the header's tasks): it
 * reads again once a contract was added or changed, or a client's Green Invoice id was.
 */
export const { notify: notifyContractsChanged, useOnChange: useOnContractsChanged } =
  createChangeSignal();
