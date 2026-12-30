// Puts a version of the three servers live without an interruption. `.github/workflows/release.yml`
// runs it; docs/operations/releases.md explains the whole release.
//
//   node scripts/release-servers.ts switch <version>
//   node scripts/release-servers.ts clean-up
//
// Every server runs on Azure App Service, with a second slot beside the live one that is stopped
// between releases. The new version starts in the second slots, where the API server also applies its
// migrations. Once all of them answer, Azure swaps the slots, the API server first. The version that
// was live ends up in the second slot, so going back to it is the same release the other way round.
//
// Needs the Azure CLI, signed in, and the settings that `serversFrom` reads. The workflow's log is
// public: say nothing here that names a server, its address or a setting.
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { get } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

const SLOT = 'next';
const API_VERSION = '2025-05-01';
/** The access rule that lets the machine this runs on reach the second slots. */
const RULE = 'release';
/** Set on the API server's second slot, and only there: its new version applies the migrations. */
const MIGRATE = 'MIGRATE_ON_START';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** A migration may take long. The host itself gives a server 30 minutes to start. */
const START_LIMIT = 35 * MINUTE;
const PUBLIC_LIMIT = 4 * MINUTE;
/** Azure spreads requests over several machines, so one good answer says little. */
const ANSWERS_IN_A_ROW = 5;

export type Server = {
  name: string;
  /** The image in the registry, without its version. */
  image: string;
  healthPath: string;
  /** Applies migrations when it starts, and names its version in the health check. */
  isApi?: boolean;
  /** Its resource id in Azure. */
  app: string;
  /** Where its users reach it. */
  publicUrl: string;
};

export type Answer = { status: number; body: string; release: string | null };

/** Everything that reaches outside, so that the tests can stand in for it. */
export type Outside = {
  az: (...args: string[]) => Promise<string>;
  ask: (url: string) => Promise<Answer>;
  /** The address that this machine's requests come from. */
  myAddress: () => Promise<string>;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
  log: (line: string) => void;
  /** Keeps a text out of the public log. */
  hide: (text: string) => void;
};

type Rule = { name?: string; [key: string]: unknown };
type Config = { linuxFxVersion?: string; ipSecurityRestrictions?: Rule[] | null };

/** The servers, from the settings that the release's GitHub environment holds. */
export function serversFrom(env: NodeJS.ProcessEnv): { registry: string; servers: Server[] } {
  const setting = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set. See docs/operations/releases.md.`);
    return value;
  };
  return {
    registry: setting('AZURE_REGISTRY'),
    servers: [
      {
        name: 'API server',
        image: 'accounter-server',
        healthPath: '/ready',
        isApi: true,
        app: setting('AZURE_API_APP'),
        publicUrl: setting('API_URL'),
      },
      {
        name: 'MCP server',
        image: 'accounter-mcp-server',
        healthPath: '/health',
        app: setting('AZURE_MCP_APP'),
        publicUrl: setting('MCP_URL'),
      },
      {
        name: 'Email gateway',
        image: 'accounter-email-gateway',
        healthPath: '/health',
        app: setting('AZURE_GATEWAY_APP'),
        publicUrl: setting('GATEWAY_URL'),
      },
    ],
  };
}

/** What this script needs of Azure's own API. */
function azure({ az }: Outside) {
  const send = (method: 'get' | 'patch' | 'post', path: string, ...more: string[]) => {
    const url = `https://management.azure.com${path}?api-version=${API_VERSION}`;
    return az('rest', '--method', method, '--url', url, ...more);
  };
  const read = async (path: string, method: 'get' | 'post' = 'get') =>
    JSON.parse(await send(method, path)).properties;
  return {
    config: (id: string): Promise<Config> => read(`${id}/config/web`),
    hostName: async (id: string): Promise<string> => (await read(id)).defaultHostName,
    /** The names of the settings that stay with a slot when the slots are swapped. */
    settingsOfSlots: async (app: string): Promise<string[]> =>
      (await read(`${app}/config/slotConfigNames`)).appSettingNames ?? [],
    settings: (id: string): Promise<Record<string, string>> =>
      read(`${id}/config/appsettings/list`, 'post'),
    change: (id: string, properties: Config) =>
      send('patch', `${id}/config/web`, '--body', JSON.stringify({ properties })),
    start: (id: string) => send('post', `${id}/start`),
    stop: (id: string) => send('post', `${id}/stop`),
    /** Swaps the live slot and the second one. Azure first starts the new version again with the
     * live slot's settings, and leaves everything as it is when that fails. */
    swap: (app: string) => {
      const { group, name } = partsOf(app);
      const slots = ['--slot', SLOT, '--target-slot', 'production'];
      const where = ['--resource-group', group, '--name', name, ...slots];
      return az('webapp', 'deployment', 'slot', 'swap', ...where, '--output', 'none');
    },
  };
}

function partsOf(app: string): { group: string; name: string } {
  const [, group, name] =
    app.match(/^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\/.*\/sites\/([^/]+)$/i) ?? [];
  if (!group || !name) throw new Error('A server setting is not the resource id of a web app.');
  return { group, name };
}

const secondSlotOf = (server: Server) => `${server.app}/slots/${SLOT}`;
const versionOf = (image: string | undefined) => image?.split(':').at(-1) ?? 'none';

/** Runs all, and only then fails with the first failure: nothing is left running unseen. */
async function all<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results = await Promise.allSettled(items.map(task));
  return results.map(result => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

export type Released = { version: string; before: string };

/**
 * Makes `version` the live one. Whatever fails before the first swap leaves the live version alone.
 * A server that does not answer its users after its own swap is swapped back.
 */
export async function switchTo(
  version: string,
  { registry, servers }: { registry: string; servers: Server[] },
  outside: Outside,
): Promise<Released> {
  const { log } = outside;
  const { config, hostName, settings, settingsOfSlots, change, start, stop, swap } = azure(outside);

  const states = await all(servers, async server => {
    const slot = secondSlotOf(server);
    outside.hide(partsOf(server.app).name);
    const [live, second, host] = await Promise.all([
      config(server.app),
      config(slot),
      hostName(slot),
    ]);
    outside.hide(host);
    return {
      ...server,
      slot,
      host,
      wanted: `DOCKER|${registry}/${server.image}:${version}`,
      live: live.linuxFxVersion,
      second: second.linuxFxVersion,
      rules: (second.ipSecurityRestrictions ?? []).filter(rule => rule.name !== RULE),
    };
  });
  type State = (typeof states)[number];

  const before = versionOf(states[0]?.live);
  const changing = states.filter(({ live, wanted }) => live !== wanted);
  if (changing.length === 0) {
    log(`${version} is live already.`);
    return { version, before };
  }

  // Without these two, the new version would go live on a database that misses its migrations, or
  // the live servers would apply migrations whenever they start.
  const api = changing.find(server => server.isApi);
  if (api) {
    const [values, names] = await Promise.all([settings(api.slot), settingsOfSlots(api.app)]);
    if (values[MIGRATE] !== '1' || !names.includes(MIGRATE)) {
      throw new Error(`${MIGRATE} is not a setting of the API server's second slot.`);
    }
  }

  log(`Starting ${version} beside ${before}, which stays live.`);
  const address = await outside.myAddress();
  await all(changing, async ({ slot, wanted, rules }) => {
    await stop(slot);
    await change(slot, {
      linuxFxVersion: wanted,
      ipSecurityRestrictions: [
        ...rules,
        { name: RULE, ipAddress: `${address}/32`, action: 'Allow', tag: 'Default', priority: 300 },
      ],
    });
    await start(slot);
  });

  /** Asks until the answers are good. When the time is up, returns what the last one was. */
  async function problemAt(url: string, limit: number, isGood: (answer: Answer) => boolean) {
    const end = outside.now() + limit;
    let last = 'there was no answer';
    for (let good = 0; good < ANSWERS_IN_A_ROW;) {
      if (outside.now() > end) return last;
      const answer = await outside.ask(url);
      if (answer.status) last = `the last answer was ${answer.status}`;
      good = isGood(answer) ? good + 1 : 0;
      await outside.sleep(3 * SECOND);
    }
    return null;
  }

  const releases = new Map<State, string | null>();
  await all(changing, async server => {
    const { name, isApi, host, healthPath, second, wanted } = server;
    const problem = await problemAt(`https://${host}${healthPath}`, START_LIMIT, answer => {
      if (answer.body.includes('migrations-failed')) {
        throw new Error(
          `The migrations of ${version} failed, so ${before} stays live. The log of the API server's second slot says which one, and why.`,
        );
      }
      // An old container can answer for a moment longer, while the new one still applies its
      // migrations, and a swap would stop them. So the version counts, unless the slot held this
      // version before. Versions from before December 30, 2026 do not name themselves.
      const isNewOne = !isApi || answer.release === version || second === wanted;
      if (answer.status !== 200 || !isNewOne) return false;
      releases.set(server, answer.release);
      return true;
    });
    if (problem) {
      throw new Error(`${name}: ${version} did not start, so ${before} stays live (${problem}).`);
    }
    log(`${name}: ${version} is ready.`);
  });

  async function goLive(server: State) {
    const { name, app, publicUrl, healthPath, live, wanted } = server;
    await swap(app);
    const isSwapped = (await config(app)).linuxFxVersion === wanted;
    const problem = isSwapped
      ? await problemAt(
          `${publicUrl}${healthPath}`,
          PUBLIC_LIMIT,
          ({ status, release }) => status === 200 && release === releases.get(server),
        )
      : 'Azure did not switch to it';
    if (problem) {
      await swap(app);
      throw new Error(
        `${name}: ${version} did not answer its users, so ${versionOf(live)} is live again (${problem}).`,
      );
    }
    log(`${name}: ${version} is live.`);
  }
  // The others call the API server, so it goes first.
  if (api) await goLive(api);
  await all(
    changing.filter(server => server !== api),
    goLive,
  );
  return { version, before };
}

/** Stops the second slots and closes them again. Safe to run at any time, also twice. */
export async function cleanUp({ servers }: { servers: Server[] }, outside: Outside): Promise<void> {
  const { config, change, stop } = azure(outside);
  await all(servers, async server => {
    outside.hide(partsOf(server.app).name);
    const slot = secondSlotOf(server);
    await stop(slot);
    const { ipSecurityRestrictions: rules } = await config(slot);
    if (rules?.some(rule => rule.name === RULE)) {
      await change(slot, { ipSecurityRestrictions: rules.filter(rule => rule.name !== RULE) });
    }
  });
  outside.log('The second slots are stopped.');
}

const run = promisify(execFile);

function realOutside(env: NodeJS.ProcessEnv): Outside {
  return {
    az: async (...args) => {
      try {
        return (await run('az', args, { maxBuffer: 16 * 1024 * 1024 })).stdout;
      } catch (error) {
        const said = (error as { stderr?: string }).stderr?.trim() || String(error);
        throw new Error(`Azure refused "az ${args.slice(0, 3).join(' ')}": ${said}`, {
          cause: error,
        });
      }
    },
    ask: async url => {
      try {
        const response = await fetch(url, {
          redirect: 'manual',
          signal: AbortSignal.timeout(20 * SECOND),
        });
        const body = (await response.text()).slice(0, 2000);
        return { status: response.status, body, release: response.headers.get('x-release') };
      } catch {
        return { status: 0, body: '', release: null };
      }
    },
    // Cloudflare says which address it sees, on every site it serves. App Service takes IPv4.
    myAddress: () =>
      new Promise((resolve, reject) => {
        get(`${env['API_URL']}/cdn-cgi/trace`, { family: 4 }, async response => {
          let text = '';
          for await (const part of response) text += part;
          const address = text.match(/^ip=(\d+\.\d+\.\d+\.\d+)$/m)?.[1];
          if (address) resolve(address);
          else reject(new Error('Could not find out the address of this machine.'));
        }).on('error', reject);
      }),
    sleep: wait,
    now: Date.now,
    log: line => console.log(line),
    hide: text => {
      if (env['GITHUB_ACTIONS']) console.log(`::add-mask::${text}`);
    },
  };
}

async function main([command, version]: string[], env: NodeJS.ProcessEnv) {
  const outside = realOutside(env);
  const settings = serversFrom(env);
  if (command === 'clean-up') return cleanUp(settings, outside);
  if (command !== 'switch' || !/^[0-9a-f]{9}$/.test(version ?? '')) {
    throw new Error('Say "switch" and a version, or "clean-up".');
  }

  const { before } = await switchTo(version!, settings, outside);
  if (env['GITHUB_STEP_SUMMARY']) {
    appendFileSync(
      env['GITHUB_STEP_SUMMARY'],
      `**${version}** is live. Before it: **${before}**.\n\nTo go back, run this workflow on \`prod\` with \`${before}\`. That does not undo migrations.\n`,
    );
  }
}

if (import.meta.main) {
  main(process.argv.slice(2), process.env).catch((error: Error) => {
    console.error(process.env['GITHUB_ACTIONS'] ? `::error::${error.message}` : error.message);
    process.exit(1);
  });
}
