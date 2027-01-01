/** How people sign in to this server. Null in the environment when it is off. */
export type SignInConfig = {
  /** This server's origin as a browser reaches it. Also the issuer of the tokens MCP clients get. */
  publicUrl: string;
  /** The web app's origin: where links in emails go and where a sign-in returns to. */
  frontendUrl: string;
  /** The origins that may use the session cookie. */
  allowedOrigins: ReadonlySet<string>;
  /** Whether the browser reaches this server over https, which the cookie then requires. */
  secureCookies: boolean;
  google: { clientId: string; clientSecret: string } | null;
  /** The domain passkeys belong to. A passkey works on it and on every subdomain. */
  passkeyRpId: string;
  /** From when on everybody signs in with two steps. Null when that is up to each person. */
  secondStepRequiredFrom: Date | null;
  mcp: McpConfig | null;
};

/** The MCP server this server issues tokens for. */
export type McpConfig = {
  /** The connector's address, `/mcp` included: the audience of its tokens. */
  resourceUrl: string;
  /** What the MCP server proves itself with when it calls the API for a user. */
  serverSecret: string;
};

export type SignInVariables = {
  AUTH_PUBLIC_URL?: string;
  AUTH_ALLOWED_ORIGINS?: string;
  FRONTEND_URL?: string;
  GOOGLE_SIGN_IN_CLIENT_ID?: string;
  GOOGLE_SIGN_IN_CLIENT_SECRET?: string;
  PASSKEY_RP_ID?: string;
  SECOND_STEP_REQUIRED_FROM?: string;
  MCP_RESOURCE_URL?: string;
  MCP_SERVER_SECRET?: string;
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLoopbackUrl(url: string): boolean {
  return LOOPBACK_HOSTS.has(new URL(url).hostname);
}

/** Each variable that is wrong, with what is wrong with it. Empty when sign-in is off or fine. */
export function signInProblems(vars: SignInVariables): { variable: string; message: string }[] {
  const problems: { variable: string; message: string }[] = [];
  const add = (variable: keyof SignInVariables, message: string) =>
    problems.push({ variable, message });

  if (!!vars.GOOGLE_SIGN_IN_CLIENT_ID !== !!vars.GOOGLE_SIGN_IN_CLIENT_SECRET) {
    add(
      'GOOGLE_SIGN_IN_CLIENT_ID',
      'GOOGLE_SIGN_IN_CLIENT_ID and GOOGLE_SIGN_IN_CLIENT_SECRET must be set together.',
    );
  }
  if (!!vars.MCP_RESOURCE_URL !== !!vars.MCP_SERVER_SECRET) {
    add('MCP_RESOURCE_URL', 'MCP_RESOURCE_URL and MCP_SERVER_SECRET must be set together.');
  }

  if (!vars.AUTH_PUBLIC_URL) {
    for (const variable of [
      'GOOGLE_SIGN_IN_CLIENT_ID',
      'SECOND_STEP_REQUIRED_FROM',
      'MCP_RESOURCE_URL',
    ] as const) {
      if (vars[variable]) {
        add(variable, `${variable} needs AUTH_PUBLIC_URL, which turns signing in on.`);
      }
    }
    return problems;
  }

  if (!vars.FRONTEND_URL) {
    add('FRONTEND_URL', 'FRONTEND_URL is required when AUTH_PUBLIC_URL is set.');
  }
  // Over plain http anyone on the way can read the session cookie and the links in emails.
  for (const variable of ['AUTH_PUBLIC_URL', 'FRONTEND_URL', 'MCP_RESOURCE_URL'] as const) {
    const value = vars[variable];
    if (value && new URL(value).protocol !== 'https:' && !isLoopbackUrl(value)) {
      add(variable, `${variable} must use https, except on localhost.`);
    }
  }
  for (const origin of splitOrigins(vars.AUTH_ALLOWED_ORIGINS)) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      add(
        'AUTH_ALLOWED_ORIGINS',
        `AUTH_ALLOWED_ORIGINS has "${origin}", which is not an origin such as https://app.example.com.`,
      );
    }
  }
  if (vars.PASSKEY_RP_ID && vars.FRONTEND_URL) {
    const { hostname } = new URL(vars.FRONTEND_URL);
    if (hostname !== vars.PASSKEY_RP_ID && !hostname.endsWith(`.${vars.PASSKEY_RP_ID}`)) {
      add(
        'PASSKEY_RP_ID',
        `PASSKEY_RP_ID must be the domain of FRONTEND_URL (${hostname}) or a parent of it.`,
      );
    }
  }
  return problems;
}

function splitOrigins(origins: string | undefined): string[] {
  return (origins ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
}

/** The configuration the variables describe, once {@link signInProblems} found nothing wrong. */
export function toSignInConfig(vars: SignInVariables): SignInConfig | null {
  if (!vars.AUTH_PUBLIC_URL || !vars.FRONTEND_URL) {
    return null;
  }
  const publicUrl = new URL(vars.AUTH_PUBLIC_URL);
  const frontend = new URL(vars.FRONTEND_URL);
  return {
    publicUrl: publicUrl.origin,
    frontendUrl: frontend.origin,
    allowedOrigins: new Set([frontend.origin, ...splitOrigins(vars.AUTH_ALLOWED_ORIGINS)]),
    secureCookies: publicUrl.protocol === 'https:',
    google:
      vars.GOOGLE_SIGN_IN_CLIENT_ID && vars.GOOGLE_SIGN_IN_CLIENT_SECRET
        ? {
            clientId: vars.GOOGLE_SIGN_IN_CLIENT_ID,
            clientSecret: vars.GOOGLE_SIGN_IN_CLIENT_SECRET,
          }
        : null,
    passkeyRpId: vars.PASSKEY_RP_ID ?? frontend.hostname.replace(/^www\./, ''),
    secondStepRequiredFrom: vars.SECOND_STEP_REQUIRED_FROM
      ? new Date(vars.SECOND_STEP_REQUIRED_FROM)
      : null,
    mcp:
      vars.MCP_RESOURCE_URL && vars.MCP_SERVER_SECRET
        ? { resourceUrl: vars.MCP_RESOURCE_URL, serverSecret: vars.MCP_SERVER_SECRET }
        : null,
  };
}

/** Whether a login alone signs nobody in any more, whatever they have set up. */
export function isSecondStepRequired(config: SignInConfig | null): boolean {
  const from = config?.secondStepRequiredFrom;
  return !!from && from.getTime() <= Date.now();
}

/** Hosts under which every customer gets a subdomain: two of them are different sites. */
const SHARED_HOSTING = [
  'onrender.com',
  'pages.dev',
  'workers.dev',
  'vercel.app',
  'netlify.app',
  'herokuapp.com',
  'azurewebsites.net',
];

function siteOf(url: string): string {
  const { hostname } = new URL(url);
  const labels = hostname.split('.');
  // `example.co.il`: a country's second-level domain is not a site of its own.
  const underCountryDomain = /(^|\.)(co|com|org|net|gov|ac)\.[a-z]{2}$/.test(hostname);
  const shared = SHARED_HOSTING.some(suffix => hostname.endsWith(`.${suffix}`));
  return labels.slice(underCountryDomain || shared ? -3 : -2).join('.');
}

/**
 * Whether a browser treats the two addresses as one site. If it does not, it leaves the session
 * cookie out of the web app's requests, and people look signed out right after signing in.
 *
 * Good enough for a warning at startup: it knows common suffixes, not the whole public suffix list.
 */
export function isSameSite(one: string, other: string): boolean {
  return new URL(one).protocol === new URL(other).protocol && siteOf(one) === siteOf(other);
}
