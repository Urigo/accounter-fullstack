import type { ServerDictionary } from '../server-text.js';

/** Every `*.json` file of this folder as one dictionary. Loaded by `../server-text.ts`, in Hebrew. */
export const serverHebrew: ServerDictionary = Object.assign(
  {},
  ...Object.values(
    import.meta.glob<ServerDictionary>('./*.json', { eager: true, import: 'default' }),
  ),
);
