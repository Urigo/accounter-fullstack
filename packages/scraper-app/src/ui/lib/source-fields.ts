import type { ConfigurableSourceType, PoalimSource } from './source-types.js';

export type SourceField = {
  /** The property of the source it is stored in. */
  name: string;
  label: string;
  /** Hidden until the user asks to see it. */
  secret?: boolean;
  optional?: boolean;
  description?: string;
  /** What is wrong with a value, for the user to correct. */
  problem?: (value: string) => string | null;
};

/**
 * A full path, as the server will accept it: `/…`, `~` or `~/…`, or a Windows drive or share.
 * The server makes the final check (and also refuses a folder inside the app's own checkout);
 * this only catches the common slip of a path without its leading `/` before saving.
 */
const FULL_PATH = /^(\/|~([\\/]|$)|[A-Za-z]:[\\/]|\\\\)/;

export function profileDirProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '' || FULL_PATH.test(trimmed)) return null;
  return `"${trimmed}" is not a full path: it would be created inside the folder this app runs from. Start it with / or ~/, for example ~/.accounter/payoneer-profile.`;
}

const PASSWORD: SourceField = { name: 'password', label: 'Password', secret: true };
const USERNAME: SourceField = { name: 'username', label: 'Username' };
const USER_CODE: SourceField = { name: 'userCode', label: 'User code' };
const OWNER_ID: SourceField = { name: 'ownerId', label: 'ID number' };
const LAST_6_DIGITS: SourceField = { name: 'last6Digits', label: 'Last 6 digits of the card' };

export const NICKNAME: SourceField = {
  name: 'nickname',
  label: 'Nickname',
  optional: true,
  description: 'What to call this login here. Helpful when you have two of the same bank.',
};

/** What each bank asks for to sign in, in the order its own site asks. */
export const SOURCE_FIELDS: Record<ConfigurableSourceType, readonly SourceField[]> = {
  poalim: [USER_CODE, PASSWORD],
  discount: [
    { name: 'ID', label: 'ID number' },
    PASSWORD,
    { name: 'code', label: 'Identification code', optional: true },
  ],
  isracard: [OWNER_ID, PASSWORD, LAST_6_DIGITS],
  amex: [OWNER_ID, PASSWORD, LAST_6_DIGITS],
  cal: [USERNAME, PASSWORD, { name: 'last4Digits', label: 'Last 4 digits of the card' }],
  max: [USERNAME, PASSWORD],
  'otsar-hahayal': [USER_CODE, PASSWORD],
  leumi: [USERNAME, PASSWORD],
  payoneer: [
    { name: 'username', label: 'Email' },
    PASSWORD,
    {
      name: 'profileDir',
      label: 'Browser profile folder',
      optional: true,
      description:
        'Kept between runs, so Payoneer can recognise this computer and skip most checks next time. It holds your Payoneer session and is not encrypted like the vault: give a full path to a private folder outside this app’s code, for example ~/.accounter/payoneer-profile. Leave it empty to start from a blank browser every run.',
      problem: profileDirProblem,
    },
  ],
};

/** What the user should know before adding a source of a type. */
export const SOURCE_NOTES: Partial<Record<ConfigurableSourceType, string>> = {
  payoneer:
    'A Payoneer run always opens a browser window, whatever the settings say. The email and password are filled in for you; complete the checks Payoneer asks for (a verification code, a picture check, an email confirmation) in that window.',
};

export type PoalimOption = 'isBusinessAccount' | 'fetchSecurities' | 'fetchDepositsTaxEvents';

/** What a Poalim login can be told to do beside reading its accounts. */
export const POALIM_OPTIONS: readonly {
  name: PoalimOption & keyof NonNullable<PoalimSource['options']>;
  label: string;
  description: string;
}[] = [
  {
    name: 'isBusinessAccount',
    label: 'Business account',
    description: 'Signs in on the bank’s site for businesses.',
  },
  {
    name: 'fetchSecurities',
    label: 'Read securities',
    description: 'Also the portfolio, its trades and its dividends.',
  },
  {
    name: 'fetchDepositsTaxEvents',
    label: 'Read deposit tax',
    description: 'Also the interest on deposits and the tax withheld from it.',
  },
];
