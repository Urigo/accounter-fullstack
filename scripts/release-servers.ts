// Puts a version of the servers live without an interruption. `.github/workflows/release.yml` runs it;
// docs/operations/releases.md explains the whole release.
//
//   node scripts/release-servers.ts switch <version>
//   node scripts/release-servers.ts clean-up
//
// Every server runs on Azure App Service, with a second slot beside the live one that is stopped
// between releases. The new version starts in the second slots, where the API server also applies its
// migrations. Once all of them answer, Azure swaps the slots, and a server that others call goes before
// them. The version that was live ends up in the second slot, so going back to it is the same release
// the other way round.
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
/** Users see the errors of a version that does not work until this is over. */
const PUBLIC_LIMIT = 2 * MINUTE;
/** The access rule of a second slot takes effect well within this time. */
const DOOR_LIMIT = 5 * MINUTE;
/** How long a swap may still go through after Azure's client said that it is done, or gave up. */
const SWAP_LIMIT = 10 * MINUTE;
/** Azure spreads requests over several machines, so one good answer says little. */
const ANSWERS_IN_A_ROW = 5;
/** Settings of Azure's own logs. They stay with their slot, though Azure does not list them so. */
const LOG_SETTINGS = ['WEBSITE_HTTPLOGGING_RETENTION_DAYS', 'DIAGNOSTICS_AZUREBLOBRETENTIONDAYS'];

export type Server = {
  name: string;
  /** The image in the registry, without its version. */
  image: string;
  healthPath: string;
  /** Applies migrations when it starts, and names its version in the health check. */
  isApi?: boolean;
  /** Its resource id in Azure. */
  app: string;
  /** Where its users reach it. Null for one that only the API server reaches. */
  publicUrl: string | null;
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
  const pagePictures = env['AZURE_PICTURES_APP'];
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
      ...(pagePictures
        ? [
            {
              name: 'Page pictures',
              image: 'accounter-page-pictures',
              healthPath: '/health',
              app: pagePictures,
              publicUrl: null,
            },
          ]
        : []),
    ],
  };
}

/** Those that a version has an image of. An older version can lack one, and that server stays as it is. */
export function serversIn(images: string | undefined, servers: Server[]): Server[] {
  const found = servers.filter(({ image }) => images?.split(' ').includes(image));
  if (!found.some(server => server.isApi)) {
    throw new Error('IMAGES does not name the images of this version.');
  }
  return found;
}

/** What this script needs of Azure's own API. */
function azure({ az, sleep }: Outside) {
  const send = (method: 'get' | 'patch' | 'post', path: string, ...more: string[]) => {
    const url = `https://management.azure.com${path}?api-version=${API_VERSION}`;
    return az('rest', '--method', method, '--url', url, ...more);
  };
  /** Tries a few times: a release should not end halfway because one question got lost. */
  const read = async (path: string, method: 'get' | 'post' = 'get', tries = 3) => {
    try {
      return JSON.parse(await send(method, path)).properties;
    } catch (error) {
      if (tries === 1) throw error;
      await sleep(5 * SECOND);
      return read(path, method, tries - 1);
    }
  };
  return {
    config: (id: string): Promise<Config> => read(`${id}/config/web`),
    hostName: async (id: string): Promise<string> => (await read(id)).defaultHostName,
    /** The names of the settings that stay with a slot when the slots are swapped. */
    settingsOfSlots: async (app: string): Promise<string[]> => [
      ...((await read(`${app}/config/slotConfigNames`)).appSettingNames ?? []),
      ...LOG_SETTINGS,
    ],
    settings: (id: string): Promise<Record<string, string>> =>
      read(`${id}/config/appsettings/list`, 'post'),
    change: (id: string, properties: Config) =>
      send('patch', `${id}/config/web`, '--body', JSON.stringify({ properties })),
    start: (id: string) => send('post', `${id}/start`),
    stop: (id: string) => send('post', `${id}/stop`),
    /** Takes back what a swap that failed, or was cut off, may have prepared in the second slot. */
    forgetSwap: (slot: string) => send('post', `${slot}/resetSlotConfig`),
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

/** Runs all, and only then fails, with every failure: nothing is left running or unsaid. */
async function all<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results = await Promise.allSettled(items.map(task));
  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length > 0) {
    throw new Error(failures.map(({ reason }) => (reason as Error).message).join('\n'), {
      cause: failures[0]!.reason,
    });
  }
  return results.map(result => (result as PromiseFulfilledResult<R>).value);
}

/** The status that a server answers. Asks up to three times, because one answer can get lost. */
async function statusAt(
  url: string,
  { ask, sleep }: Outside,
  isClear: (status: number) => boolean,
): Promise<number> {
  for (let tries = 1; ; tries++) {
    const { status } = await ask(url);
    if (isClear(status) || tries === 3) return status;
    await sleep(3 * SECOND);
  }
}

/** The settings that a swap would change for the live slot, because only the others stay with it. */
function movingSettings(
  live: Record<string, string>,
  second: Record<string, string>,
  staying: string[],
): string[] {
  const names = new Set([...Object.keys(live), ...Object.keys(second)]);
  return [...names].filter(name => !staying.includes(name) && live[name] !== second[name]);
}

/** `before` is the version that was replaced, or null when there was nothing to replace. */
export type Released = { version: string; before: string | null };

/**
 * Makes `version` the live one. Whatever fails before the first swap leaves the live version alone.
 * A server that does not answer its users after its own swap is swapped back.
 *
 * Running it again does only what is missing, but asks every server again: one that has the version
 * already can still be broken.
 */
export async function switchTo(
  version: string,
  { registry, servers }: { registry: string; servers: Server[] },
  outside: Outside,
): Promise<Released> {
  const { log } = outside;
  const { config, hostName, settings, settingsOfSlots, change, start, stop, swap, forgetSwap } =
    azure(outside);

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
  const changing = states.filter(({ live, wanted }) => live !== wanted);
  // The API server is the first of them.
  const before = changing[0] ? versionOf(changing[0].live) : null;

  /** Asks until the answers are good. When the time is up, returns what the last one was. */
  async function problemAt(url: string, limit: number, isGood: (answer: Answer) => boolean) {
    const end = outside.now() + limit;
    let last = 'there was no answer';
    for (let good = 0; good < ANSWERS_IN_A_ROW;) {
      if (outside.now() > end) return last;
      const answer = await outside.ask(url);
      if (answer.status) {
        last = `the last answer was ${answer.status}${answer.release ? ` from ${answer.release}` : ''}`;
      }
      good = isGood(answer) ? good + 1 : 0;
      await outside.sleep(3 * SECOND);
    }
    return null;
  }

  // After a switch this machine asks the public addresses, and if they turned it away, a version
  // that works would look broken. A live version that is down does not stop its own repair.
  await all(states, async ({ name, publicUrl, healthPath }) => {
    if (!publicUrl) return;
    const isClear = (status: number) => status < 300 || status >= 500;
    const status = await statusAt(`${publicUrl}${healthPath}`, outside, isClear);
    if (!isClear(status)) {
      throw new Error(
        `${name}: its public address turns this machine away (${status}), so nothing could be checked there. Either the live server is stopped, or Cloudflare refuses this machine. Nothing was changed.`,
      );
    }
  });
  await all(changing, async ({ name, app, slot, isApi }) => {
    // Otherwise a release that was cut off would stop this one: its slot can have settings that
    // belong to the live one.
    await forgetSwap(slot).catch(() => {});
    const [live, second, staying] = await Promise.all([
      settings(app),
      settings(slot),
      settingsOfSlots(app),
    ]);
    // Without these two, the new version would go live on a database that misses its migrations, or
    // the live servers would apply migrations whenever they start.
    if (isApi && (second[MIGRATE] !== '1' || !staying.includes(MIGRATE))) {
      throw new Error(`${MIGRATE} is not a setting of the API server's second slot.`);
    }
    const moving = movingSettings(live, second, staying);
    if (moving.length > 0) {
      throw new Error(
        `${name}: the two slots do not have the same ${moving.join(', ')}. The switch would put the second slot's live, so set both alike first.`,
      );
    }
  });

  if (changing.length > 0) {
    log(`Starting ${version} beside ${before}, which stays live.`);
    const address = await outside.myAddress();
    await all(changing, async ({ slot, wanted, rules }) => {
      await stop(slot);
      await change(slot, {
        linuxFxVersion: wanted,
        ipSecurityRestrictions: [
          ...rules,
          {
            name: RULE,
            ipAddress: `${address}/32`,
            action: 'Allow',
            tag: 'Default',
            priority: 300,
          },
        ],
      });
      await start(slot);
    });
  }

  const opened = outside.now();
  const releases = new Map<State, string | null>();
  await all(changing, async server => {
    const { name, isApi, host, healthPath, second, wanted } = server;
    const problem = await problemAt(`https://${host}${healthPath}`, START_LIMIT, answer => {
      if (answer.body.includes('migrations-failed')) {
        throw new Error(
          `The migrations of ${version} failed, so ${before} stays live. The log of the API server's second slot says which one, and why.`,
        );
      }
      if (answer.status === 403 && outside.now() > opened + DOOR_LIMIT) {
        throw new Error(
          `${name}: the second slot turns this machine away, so ${before} stays live. Its access rule names another address than the one this machine comes from.`,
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

  /** Swaps, and returns what went wrong. What is live then decides, not what Azure's client says: it
   * can give up on a swap that still goes through. */
  async function swapTo(image: string | undefined, { app, slot }: State): Promise<string | null> {
    const refusal = await swap(app).then(
      () => 'Azure did not say why',
      (error: Error) => error.message,
    );
    // Without the right to swap, nothing has begun that could still go through.
    const end = outside.now() + (refusal.includes('AuthorizationFailed') ? 0 : SWAP_LIMIT);
    while ((await config(app)).linuxFxVersion !== image) {
      if (outside.now() > end) {
        await forgetSwap(slot).catch(() => {});
        return refusal;
      }
      await outside.sleep(5 * SECOND);
    }
    return null;
  }

  async function goLive(server: State) {
    const { name, publicUrl, healthPath, live, second, wanted } = server;
    const old = versionOf(live);
    const isChanging = releases.has(server);
    if (isChanging) {
      const refusal = await swapTo(wanted, server);
      if (refusal) {
        throw new Error(
          `${name}: could not switch to ${version}, so ${old} stays live (${refusal}).`,
        );
      }
    }

    // Nobody can ask one that only the API server reaches. But a swap goes through only once the new
    // version has started with the live slot's settings.
    const problem =
      publicUrl &&
      (await problemAt(
        `${publicUrl}${healthPath}`,
        PUBLIC_LIMIT,
        ({ status, release }) =>
          status === 200 &&
          (isChanging ? release === releases.get(server) : (release ?? version) === version),
      ));
    if (problem && !isChanging) {
      throw new Error(
        `${name}: its users get no answer now. ${version} is live and does not work (${problem}). Go back to the version before it, ${versionOf(second)}.`,
      );
    }
    if (problem) {
      const refusal = await swapTo(live, server);
      throw new Error(
        refusal
          ? `${name}: its users get no answer now. ${version} is live and does not work (${problem}), and switching back to ${old} failed (${refusal}). Run this workflow with ${old}.`
          : `${name}: ${version} did not answer its users, so ${old} is live again (${problem}).`,
      );
    }
    log(`${name}: ${version} is live${isChanging ? '' : ' already'}.`);
  }
  // One that others call goes before them. The API server calls those that only it reaches, and all the
  // others call the API server.
  await all(
    states.filter(server => !server.publicUrl),
    goLive,
  );
  await all(
    states.filter(server => server.isApi),
    goLive,
  );
  await all(
    states.filter(server => server.publicUrl && !server.isApi),
    goLive,
  );
  return { version, before };
}

/** What users reach now, server by server, and whether it answers them. */
export async function liveNow({ servers }: { servers: Server[] }, outside: Outside) {
  const { config } = azure(outside);
  const versions = await all(servers, async ({ name, app, publicUrl, healthPath }) => {
    const { linuxFxVersion } = await config(app);
    const live = `${name} ${versionOf(linuxFxVersion)}`;
    if (!publicUrl) return live;
    const status = await statusAt(`${publicUrl}${healthPath}`, outside, code => code === 200);
    const trouble = status ? ` (answers ${status})` : ' (does not answer)';
    return `${live}${status === 200 ? '' : trouble}`;
  });
  return versions.join(', ');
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

/** Azure's errors quote names, ids and addresses. The log is public, so they are cut out. */
export function withoutNames(text: string, servers: Server[]): string {
  const names = servers.flatMap(({ app }) => Object.values(partsOf(app)));
  return names
    .toSorted((one, other) => other.length - one.length)
    .reduce((rest, name) => rest.replaceAll(name, '…'), text)
    .replaceAll(/\/subscriptions\/[^\s'"]+/gi, '…')
    .replaceAll(/(https?:\/\/)?[\w.…-]*\.azure\w*\.(com|io|net)[^\s'"]*/gi, '…')
    .replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '…')
    .replaceAll(/\d+(\.\d+){3}(\/\d+)?/g, '…');
}

const run = promisify(execFile);

function realOutside(env: NodeJS.ProcessEnv, servers: Server[]): Outside {
  return {
    az: async (...args) => {
      try {
        return (await run('az', args, { maxBuffer: 16 * 1024 * 1024 })).stdout;
      } catch (error) {
        const said = (error as { stderr?: string }).stderr?.trim() || String(error);
        const command = args.slice(0, 3).join(' ');
        throw new Error(`Azure refused "az ${command}": ${withoutNames(said, servers)}`, {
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
  const settings = serversFrom(env);
  const outside = realOutside(env, settings.servers);
  if (command === 'clean-up') return cleanUp(settings, outside);
  if (command !== 'switch' || !/^[0-9a-f]{9}$/.test(version ?? '')) {
    throw new Error('Say "switch" and a version, or "clean-up".');
  }

  /** Shows on the page of the workflow's run. */
  const summarize = (text: string) => {
    const file = env['GITHUB_STEP_SUMMARY'];
    if (file) appendFileSync(file, `${text}\n`);
  };
  try {
    const servers = serversIn(env['IMAGES'], settings.servers);
    const { before } = await switchTo(version!, { ...settings, servers }, outside);
    summarize(
      before
        ? `**${version}** is live. Before it: **${before}**.\n\nTo return to that one, run this workflow on \`prod\` with \`${before}\`. That does not undo migrations.`
        : `**${version}** was live already.`,
    );
  } catch (error) {
    const live = await liveNow(settings, outside).catch(() => 'Azure does not say');
    outside.log(`Live now: ${live}.`);
    summarize(
      `The release of **${version}** stopped.\n\n${(error as Error).message}\n\nLive now: ${live}.`,
    );
    throw error;
  }
}

/** GitHub takes an annotation as one line. */
const annotation = (text: string) =>
  `::error::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;

if (import.meta.main) {
  main(process.argv.slice(2), process.env).catch((error: Error) => {
    console.error(process.env['GITHUB_ACTIONS'] ? annotation(error.message) : error.message);
    process.exit(1);
  });
}
