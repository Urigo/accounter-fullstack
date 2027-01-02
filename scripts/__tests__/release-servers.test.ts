import { describe, expect, it } from 'vitest';
import {
  cleanUp,
  liveNow,
  serversFrom,
  serversIn,
  switchTo,
  withoutNames,
  type Answer,
  type Outside,
} from '../release-servers.js';

const OLD = '0ld000000';
const NEW = 'abc123456';
const APPS = ['api', 'mcp', 'gateway'] as const;
type App = (typeof APPS)[number] | 'pictures';

const id = (app: string) =>
  `/subscriptions/s/resourceGroups/group/providers/Microsoft.Web/sites/${app}`;
const env = {
  AZURE_REGISTRY: 'registry.test',
  AZURE_API_APP: id('api'),
  AZURE_MCP_APP: id('mcp'),
  AZURE_GATEWAY_APP: id('gateway'),
  API_URL: 'https://api.public.test',
  MCP_URL: 'https://mcp.public.test',
  GATEWAY_URL: 'https://gateway.public.test',
};
const settings = serversFrom(env);
const IMAGES = {
  api: 'accounter-server',
  mcp: 'accounter-mcp-server',
  gateway: 'accounter-email-gateway',
  pictures: 'accounter-page-pictures',
};
const image = (app: App, version: string) => `DOCKER|registry.test/${IMAGES[app]}:${version}`;

type Rule = { name?: string; ipAddress?: unknown };
type Settings = Record<string, string>;
type Slot = {
  image: string;
  isRunning: boolean;
  startedAt: number;
  rules: Rule[];
  settings: Settings;
  /** Its settings from before a swap that failed, which left it with some of the live slot's. */
  prepared?: Settings;
};
/** How a version of one server behaves. */
type Behaviour = {
  startsAfter?: number;
  neverStarts?: boolean;
  migrationsFail?: boolean;
  /** Its container keeps answering for a while after another version was started in its slot. */
  lingersFor?: number;
  /** Versions from before this release process do not name themselves. */
  isNameless?: boolean;
  failsInPublic?: boolean;
  hangsInPublic?: boolean;
};

const ADMIN: Rule = { name: 'admin', ipAddress: '203.0.113.7/32' };

/** Stands in for Azure, for the servers' addresses and for the clock. */
class PretendAzure implements Outside {
  time = 0;
  said: string[] = [];
  did: string[] = [];
  apps = {
    api: this.newApp('api'),
    mcp: this.newApp('mcp'),
    gateway: this.newApp('gateway'),
    pictures: this.newApp('pictures'),
  };
  stayWithSlot = ['MIGRATE_ON_START'];
  /** The n-th swap of a server fails: for good, or only for Azure's client while it goes through. */
  swapFails: Partial<
    Record<`${App} ${number}`, 'for good' | 'without the right to' | 'only for the client'>
  > = {};
  /** For so long after Azure's client gave up, the version before stays live. */
  swapTakes = 0;
  /** A failed swap cannot be taken back, as when the release was cut off. */
  isCutOff = false;
  /** Whether the access rule names the address that the second slots see. */
  isLetIn = true;
  /** What the public addresses answer this machine, whatever runs behind them. */
  publicAnswer: number | null = null;
  lostReads = 0;
  private swappedAt = 0;

  constructor(private behaviour: (version: string, app: App) => Behaviour = () => ({})) {}

  private newApp(app: App) {
    const slot = (isRunning: boolean): Slot => ({
      image: image(app, OLD),
      isRunning,
      startedAt: -Infinity,
      rules: [ADMIN],
      settings: { KEY: 'same', ...(app === 'api' && !isRunning ? { MIGRATE_ON_START: '1' } : {}) },
    });
    return { live: slot(true), next: slot(false), previous: image(app, OLD) };
  }

  live = () => APPS.map(app => this.apps[app].live.image.split(':')[1]);
  second = () => APPS.map(app => this.apps[app].next.image.split(':')[1]);

  az = async (...args: string[]): Promise<string> => {
    const after = (name: string) => args[args.indexOf(name) + 1]!;
    if (args[0] === 'webapp') {
      const app = after('--name') as App;
      this.did.push(`swap ${app}`);
      const count = this.did.filter(step => step === `swap ${app}`).length;
      const failure = this.swapFails[`${app} ${count}`];
      const { live, next } = this.apps[app];
      const pick = ({ settings }: Slot, stays: boolean) =>
        Object.fromEntries(
          Object.entries(settings).filter(([name]) => this.stayWithSlot.includes(name) === stays),
        );
      this.time += 60_000;
      if (failure === 'without the right to') throw new Error('(LinkedAuthorizationFailed) No');
      if (failure === 'for good') {
        // It had begun to give the second slot the live one's settings.
        next.prepared = next.settings;
        next.settings = { ...pick(next, false), ...pick(live, true) };
        throw new Error('Azure refused');
      }
      this.swappedAt = failure ? this.time + this.swapTakes : 0;
      // What stays with a slot: its access rules, and the settings named so.
      this.apps[app].live = {
        ...next,
        rules: live.rules,
        settings: { ...pick(next, false), ...pick(live, true) },
      };
      this.apps[app].next = {
        ...live,
        rules: next.rules,
        settings: { ...pick(live, false), ...pick(next, true) },
      };
      if (failure) throw new Error('The connection was closed');
      return '';
    }
    const [, app, inSlot, action] =
      after('--url').match(/\/sites\/(\w+)(\/slots\/next)?(?:\/(.+))?\?/) ?? [];
    const slot = this.apps[app as App][inSlot ? 'next' : 'live'];
    const answer = (properties: unknown) => JSON.stringify({ properties });
    if (action !== 'start' && this.lostReads-- > 0) throw new Error('Try again');
    switch (`${after('--method')} ${action ?? ''}`.trim()) {
      case 'get':
        return answer({ defaultHostName: `${app}.next.test` });
      case 'get config/web': {
        const { image } = this.time < this.swappedAt ? this.apps[app as App].next : slot;
        return answer({ linuxFxVersion: image, ipSecurityRestrictions: slot.rules });
      }
      case 'get config/slotConfigNames':
        return answer({ appSettingNames: this.stayWithSlot });
      case 'post config/appsettings/list':
        return answer(slot.settings);
      case 'patch config/web': {
        expect(inSlot, 'only the second slot is ever changed').toBeTruthy();
        if (slot.prepared) throw new Error('This slot is prepared for a swap');
        const { properties } = JSON.parse(after('--body'));
        this.apps[app as App].previous = slot.image;
        slot.image = properties.linuxFxVersion ?? slot.image;
        slot.rules = properties.ipSecurityRestrictions ?? slot.rules;
        return '';
      }
      case 'post start':
      case 'post stop':
        expect(inSlot, 'the live slot is never started or stopped').toBeTruthy();
        slot.isRunning = action === 'start';
        slot.startedAt = this.time;
        this.did.push(`${action} ${app}`);
        return '';
      case 'post resetSlotConfig':
        expect(inSlot, 'the live slot is never reset').toBeTruthy();
        if (this.isCutOff) throw new Error('The release was cut off');
        slot.settings = slot.prepared ?? slot.settings;
        delete slot.prepared;
        return '';
      default:
        throw new Error(`Unexpected: az ${args.join(' ')}`);
    }
  };

  ask = async (url: string): Promise<Answer> => {
    const [, app, kind, path] = url.match(/^https:\/\/(\w+)\.(next|public)\.test(.+)$/)!;
    expect(path, 'its health check').toBe(app === 'api' ? '/ready' : '/health');
    const { live, next, previous } = this.apps[app as App];
    const slot = kind === 'next' ? next : live;
    const age = this.time - slot.startedAt;
    const nothing = { status: 503, body: '', release: null };
    if (kind === 'public' && this.publicAnswer !== null) return { ...nothing, status: this.publicAnswer };
    if (!slot.isRunning) return nothing;
    const isOpen = this.isLetIn && next.rules.some(rule => rule.ipAddress === '198.51.100.4/32');
    if (kind === 'next' && !isOpen) {
      return { status: 403, body: '', release: null };
    }

    const from = (which: string): Answer => {
      const version = which.split(':')[1]!;
      const does = this.behaviour(version, app as App);
      if (does.migrationsFail) return { status: 500, body: 'migrations-failed', release: null };
      if (does.failsInPublic && kind === 'public') return nothing;
      if (does.hangsInPublic && kind === 'public') {
        this.time += 20_000;
        return { ...nothing, status: 0 };
      }
      const hasName = app === 'api' && !does.isNameless;
      return { status: 200, body: '', release: hasName ? version : null };
    };
    const old = this.behaviour(previous.split(':')[1]!, app as App);
    if (age < (old.lingersFor ?? 0)) return from(previous);
    const does = this.behaviour(slot.image.split(':')[1]!, app as App);
    return does.neverStarts || age < (does.startsAfter ?? 10_000) ? nothing : from(slot.image);
  };

  myAddress = async () => '198.51.100.4';
  sleep = async (ms: number) => (this.time += ms);
  now = () => this.time;
  log = (line: string) => this.said.push(line);
  hide = () => {};
}

const only = (version: string, app: App | null, does: Behaviour) => (v: string, a: App) =>
  v === version && (!app || a === app) ? does : {};

describe('a release', () => {
  it('starts the new version beside the live one, then switches the API server first', async () => {
    const azure = new PretendAzure();
    await expect(switchTo(NEW, settings, azure)).resolves.toEqual({ version: NEW, before: OLD });

    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.second()).toEqual([OLD, OLD, OLD]);
    const swaps = azure.did.filter(step => step.startsWith('swap'));
    expect(swaps[0]).toBe('swap api');
    expect(swaps.slice(1).toSorted()).toEqual(['swap gateway', 'swap mcp']);
    expect(azure.did.indexOf('swap api')).toBeGreaterThan(azure.did.indexOf('start gateway'));
  });

  it('waits for a long migration', async () => {
    const azure = new PretendAzure(only(NEW, 'api', { startsAfter: 20 * 60_000 }));
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.time).toBeGreaterThan(20 * 60_000);
  });

  it('is not fooled by the old version, which can answer while the new one still migrates', async () => {
    const azure = new PretendAzure((version, app) => ({
      ...(version === OLD ? { lingersFor: 5 * 60_000 } : {}),
      ...(version === NEW && app === 'api' ? { startsAfter: 5 * 60_000 } : {}),
    }));
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.time).toBeGreaterThan(5 * 60_000);
  });

  it.each<[string, Behaviour, App, RegExp]>([
    ['its migrations fail', { migrationsFail: true }, 'api', /migrations of abc123456 failed, so 0ld000000 stays live/],
    ['the API server does not start', { neverStarts: true }, 'api', /API server: abc123456 did not start, .* \(the last answer was 503\)/],
    ['the email gateway does not start', { neverStarts: true }, 'gateway', /Email gateway: abc123456 did not start/],
  ])('leaves every live server alone when %s', async (_, does, app, message) => {
    const azure = new PretendAzure(only(NEW, app, does));
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(message);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
    expect(azure.did.filter(step => step.startsWith('swap'))).toEqual([]);
  });

  it('does not wait half an hour for a second slot that turns it away', async () => {
    const azure = new PretendAzure();
    azure.isLetIn = false;
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/turns this machine away/);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
    expect(azure.time).toBeLessThan(6 * 60_000);
  });

  it('switches back when the new version does not reach its users', async () => {
    const azure = new PretendAzure(only(NEW, 'api', { failsInPublic: true }));
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      /so 0ld000000 is live again \(the last answer was 503\)/,
    );
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
    expect(azure.did.filter(step => step.startsWith('swap'))).toEqual(['swap api', 'swap api']);
  });

  it('says so when users are left with a version that does not work', async () => {
    const azure = new PretendAzure(only(NEW, 'api', { failsInPublic: true }));
    azure.swapFails = { 'api 2': 'for good' };
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      /API server: its users get no answer now\. .* switching back to 0ld000000 failed \(Azure refused\)/,
    );
    await expect(liveNow(settings, azure)).resolves.toBe(
      'API server abc123456 (answers 503), MCP server 0ld000000, Email gateway 0ld000000',
    );

    // Running it again asks that server too, instead of taking it for done.
    azure.did = [];
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      /its users get no answer now\. .* Go back to the version before it, 0ld000000\./,
    );
    expect(azure.did.filter(step => step.startsWith('swap'))).toEqual([]);

    // And going back works.
    azure.swapFails = {};
    await switchTo(OLD, settings, azure);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
  });

  it('can be run again after it stopped halfway, and does only the rest', async () => {
    const azure = new PretendAzure();
    azure.swapFails = { 'mcp 1': 'for good' };
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      'MCP server: could not switch to abc123456, so 0ld000000 stays live (Azure refused).',
    );
    expect(azure.live()).toEqual([NEW, OLD, NEW]);

    azure.did = [];
    azure.swapFails = {};
    await expect(switchTo(NEW, settings, azure)).resolves.toEqual({ version: NEW, before: OLD });
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.second()).toEqual([OLD, OLD, OLD]);
    expect(azure.did).toEqual(['stop mcp', 'start mcp', 'swap mcp']);

    azure.did = [];
    await expect(switchTo(NEW, settings, azure)).resolves.toEqual({ version: NEW, before: null });
    expect(azure.did).toEqual([]);
  });

  it('can be run again after the switch of the API server failed', async () => {
    const azure = new PretendAzure();
    azure.swapFails = { 'api 1': 'for good' };
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/0ld000000 stays live/);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);

    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.apps.api.live.settings).toEqual({ KEY: 'same' });
  });

  it.each(['api', 'mcp'] as const)(
    'can be run again after it was cut off while the %s server was switched',
    async app => {
      const azure = new PretendAzure();
      azure.swapFails = { [`${app} 1`]: 'for good' };
      azure.isCutOff = true;
      await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/could not switch/);
      expect(azure.apps[app].next.prepared).toBeDefined();

      azure.isCutOff = false;
      await switchTo(NEW, settings, azure);
      expect(azure.live()).toEqual([NEW, NEW, NEW]);
      expect(azure.apps.api.next.settings).toEqual({ KEY: 'same', MIGRATE_ON_START: '1' });
    },
  );

  it('goes by what is live, not by what the client of Azure says', async () => {
    const azure = new PretendAzure();
    azure.swapFails = { 'api 1': 'only for the client' };
    azure.swapTakes = 8 * 60_000;
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
    expect(azure.did.filter(step => step === 'swap api')).toHaveLength(1);
  });

  it('does not wait for a switch that this machine may not make', async () => {
    const azure = new PretendAzure();
    azure.swapFails = { 'api 1': 'without the right to' };
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/could not switch .*No\)/);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
    expect(azure.time).toBeLessThan(3 * 60_000);
  });

  it('asks Azure again when a question got lost', async () => {
    const azure = new PretendAzure();
    azure.lostReads = 2;
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
  });

  it('names every server that failed', async () => {
    const azure = new PretendAzure((version, app) =>
      version === NEW && app !== 'api' ? { neverStarts: true } : {},
    );
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      /MCP server: abc123456 did not start.*\nEmail gateway: abc123456 did not start/,
    );
  });

  it('refuses to start when it could not check the new version in public', async () => {
    const azure = new PretendAzure();
    azure.publicAnswer = 403;
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/turns this machine away \(403\)/);
    expect(azure.did).toEqual([]);
    // The same when nothing is left to do: that a version could not be asked is not its fault.
    await expect(switchTo(OLD, settings, azure)).rejects.toThrow(/turns this machine away \(403\)/);
  });

  it.each([
    ['answers with errors', { failsInPublic: true }],
    ['hangs', { hangsInPublic: true }],
  ])('replaces a live version that %s', async (_, does) => {
    const azure = new PretendAzure(only(OLD, null, does));
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
  });

  it('refuses to start when the switch would change a setting of the live server', async () => {
    const azure = new PretendAzure();
    azure.apps.mcp.live.settings = { KEY: 'changed by hand', ADDED: '1' };
    await expect(switchTo(NEW, settings, azure)).rejects.toThrow(
      /^MCP server: the two slots do not have the same KEY, ADDED\./,
    );
    expect(azure.did).toEqual([]);
  });

  it('does not mind what the logs of Azure add to one slot', async () => {
    const azure = new PretendAzure();
    azure.apps.mcp.live.settings['WEBSITE_HTTPLOGGING_RETENTION_DAYS'] = '3';
    await switchTo(NEW, settings, azure);
    expect(azure.live()).toEqual([NEW, NEW, NEW]);
  });

  it('goes back to the version before, also to one that does not name itself', async () => {
    const azure = new PretendAzure(only(OLD, null, { isNameless: true }));
    await switchTo(NEW, settings, azure);
    await cleanUp(settings, azure);
    await switchTo(OLD, settings, azure);
    expect(azure.live()).toEqual([OLD, OLD, OLD]);
    expect(azure.second()).toEqual([NEW, NEW, NEW]);
  });

  it('refuses to start when the second slot would not apply the migrations', async () => {
    const without = new PretendAzure();
    without.apps.api.next.settings = { KEY: 'same' };
    const everywhere = new PretendAzure();
    everywhere.stayWithSlot = [];
    for (const azure of [without, everywhere]) {
      await expect(switchTo(NEW, settings, azure)).rejects.toThrow(/MIGRATE_ON_START is not/);
      expect(azure.did).toEqual([]);
    }
  });

  describe('of the service that draws pages, which only the API server reaches', () => {
    const all = serversFrom({ ...env, AZURE_PICTURES_APP: id('pictures') });
    const swapsOf = (azure: PretendAzure) => azure.did.filter(step => step.startsWith('swap'));

    it('switches it before the API server, which calls it', async () => {
      const azure = new PretendAzure();
      await expect(switchTo(NEW, all, azure)).resolves.toEqual({ version: NEW, before: OLD });
      expect(azure.live()).toEqual([NEW, NEW, NEW]);
      expect(azure.apps.pictures.live.image).toBe(image('pictures', NEW));
      expect(swapsOf(azure).slice(0, 2)).toEqual(['swap pictures', 'swap api']);
      await expect(liveNow(all, azure)).resolves.toMatch(/Page pictures abc123456$/);

      await cleanUp(all, azure);
      expect(azure.apps.pictures.next).toMatchObject({ isRunning: false, rules: [ADMIN] });
    });

    it('leaves every live server alone when it does not start', async () => {
      const azure = new PretendAzure(only(NEW, 'pictures', { neverStarts: true }));
      await expect(switchTo(NEW, all, azure)).rejects.toThrow(
        'Page pictures: abc123456 did not start, so 0ld000000 stays live',
      );
      expect(swapsOf(azure)).toEqual([]);
    });

    it('leaves the API server alone when it cannot be switched', async () => {
      const azure = new PretendAzure();
      azure.swapFails = { 'pictures 1': 'for good' };
      await expect(switchTo(NEW, all, azure)).rejects.toThrow('Page pictures: could not switch');
      expect(azure.live()).toEqual([OLD, OLD, OLD]);
    });

    it('leaves it as it is when it goes back to a version without one', async () => {
      const images = [IMAGES.api, IMAGES.mcp, IMAGES.gateway].join(' ');
      const servers = serversIn(images, all.servers);
      const azure = new PretendAzure();
      await switchTo(NEW, { ...all, servers }, azure);
      expect(azure.live()).toEqual([NEW, NEW, NEW]);
      expect(azure.apps.pictures.live.image).toBe(image('pictures', OLD));
      expect(azure.did.filter(step => step.endsWith('pictures'))).toEqual([]);
    });

    it('does without it until there is one', () => {
      expect(settings.servers.map(server => server.name)).not.toContain('Page pictures');
      expect(all.servers.map(server => server.name)).toContain('Page pictures');
      const { servers } = serversFrom({ ...env, AZURE_PICTURES_APP: '' });
      expect(serversIn(Object.values(IMAGES).join(' '), servers)).toEqual(settings.servers);
    });
  });

  it.each([undefined, '', 'accounter-mcp-server', 'accounter-server-2'])(
    'does not take a version without an API server for one that is live: %j',
    images => {
      expect(() => serversIn(images, settings.servers)).toThrow('IMAGES does not name the images');
    },
  );

  it('says nothing about where the servers are', async () => {
    const azure = new PretendAzure();
    await switchTo(NEW, settings, azure);
    await cleanUp(settings, azure);
    expect(azure.said.join('\n')).not.toMatch(/\.test|subscriptions|198\.51/);
  });
});

describe('the clean-up', () => {
  it('stops the second slots and takes back only its own access rule', async () => {
    const azure = new PretendAzure();
    await switchTo(NEW, settings, azure);
    expect(azure.apps.api.next.rules).toHaveLength(2);

    await cleanUp(settings, azure);
    await cleanUp(settings, azure);
    for (const app of APPS) {
      expect(azure.apps[app].next).toMatchObject({ isRunning: false, rules: [ADMIN] });
      expect(azure.apps[app].live).toMatchObject({ isRunning: true, rules: [ADMIN] });
    }
  });
});

describe('an error text of Azure', () => {
  it('keeps the reason and loses every name, id and address', () => {
    const text = [
      `(AuthorizationFailed) The client '11111111-2222-3333-4444-555555555555' may not perform action`,
      `'Microsoft.Web/sites/slots/slotsswap/action' over scope '${id('gateway')}/slots/next'.`,
      `Resource gateway in group was asked at https://gateway.scm.azurewebsites.net/api?x=1`,
      `from 203.0.113.9/32, image registry.azurecr.io/accounter-server`,
    ].join(' ');
    expect(withoutNames(text, settings.servers)).toBe(
      `(AuthorizationFailed) The client '…' may not perform action 'Microsoft.Web/sites/slots/slotsswap/action' over scope '…'. Resource … in … was asked at … from …, image …`,
    );
  });
});
