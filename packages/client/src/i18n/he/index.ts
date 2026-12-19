/*
 * Every `he/*.json` file as one dictionary. The files are split by area only so that several
 * people can work on them at once; the keys share one namespace, and `dictionary.test.ts` fails
 * when two files translate the same English differently.
 */
const files = import.meta.glob<Record<string, string>>('./*.json', {
  eager: true,
  import: 'default',
});

export const hebrew: Record<string, string> = Object.assign({}, ...Object.values(files));
