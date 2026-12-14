/** A non-production environment the header marks, so its data is never taken for the real books. */
export type AppEnvironment = {
  label: 'LOCAL' | 'STAGING' | 'PREVIEW';
  description: string;
};

function isLocalHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.test')
  );
}

/**
 * Which environment this build talks to, judged by the API it calls (the data shown is the API's)
 * and the Vite mode it was built in. Null for production, which carries no marker.
 */
export function describeAppEnvironment(graphqlUrl: string, mode: string): AppEnvironment | null {
  let hostname: string;
  try {
    hostname = new URL(graphqlUrl).hostname;
  } catch {
    hostname = '';
  }

  if (hostname && isLocalHost(hostname)) {
    return { label: 'LOCAL', description: `Local API at ${new URL(graphqlUrl).host}` };
  }
  if (hostname.includes('staging') || mode === 'staging') {
    return { label: 'STAGING', description: `Staging API at ${hostname || graphqlUrl}` };
  }
  if (mode === 'production') {
    return null;
  }
  return { label: 'PREVIEW', description: `${mode} build against ${hostname || graphqlUrl}` };
}
