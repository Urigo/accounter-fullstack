import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * Runs scripts/fetch-prod-db.sh with stand-ins for Docker, Azure and the internet, up to its first
 * question to the server. The answer there is a role that cannot read every row, which ends it. So
 * nothing is copied, and nothing leaves this machine.
 */
const SCRIPT = join(import.meta.dirname, '../fetch-prod-db.sh');
const HOST = 'made-up.example.test';
const STAND_INS = {
  docker: `case "$*" in
  'compose '*' ps -q db') echo local-db ;;
  'port local-db 5432/tcp') echo 127.0.0.1:5432 ;;
  'run '*' psql '*) echo 'f|f' ;;
esac`,
  az: `case "$*" in
  'account show '*) echo me@example.test ;;
  'account get-access-token '*) echo made-up ;;
  'postgres flexible-server list '*) printf 'a-group\\ta-server\\n' ;;
esac`,
  curl: 'echo 203.0.113.7',
  uname: 'echo "$SYSTEM"',
};
/** The script wants a person at a terminal, so this gives it one, and passes on what it says there. */
const IN_A_TERMINAL = `
import os, pty, sys
child, terminal = pty.fork()
if child == 0:
    os.execvp(sys.argv[1], sys.argv[1:])
while True:
    try:
        said = os.read(terminal, 65536)
    except OSError:
        break
    if not said:
        break
    os.write(1, said)
sys.exit(os.waitpid(child, 0)[1] >> 8)`;
const hasPython = spawnSync('python3', ['-c', 'import pty']).status === 0;

describe.skipIf(!hasPython)('fetch-prod-db.sh', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'fetch-prod-db-'));
    for (const [name, text] of Object.entries(STAND_INS)) {
      const lines = ['#!/bin/bash', `echo "${name} $*" >> "$CALLS"`, text, ''];
      writeFileSync(join(folder, name), lines.join('\n'), { mode: 0o755 });
    }
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  function run(args: string[], more: Record<string, string> = {}) {
    const calls = join(folder, 'calls');
    const { status, stdout } = spawnSync(
      'python3',
      ['-c', IN_A_TERMINAL, 'bash', SCRIPT, ...args],
      {
        encoding: 'utf8',
        timeout: 20_000,
        env: {
          PATH: `${folder}:${process.env.PATH}`,
          HOME: folder,
          CALLS: calls,
          SYSTEM: 'Darwin',
          PROD_DUMP_HOST: HOST,
          PROD_DUMP_DB: 'books',
          ...more,
        },
      },
    );
    const asked = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
    return {
      status,
      said: stdout,
      asked,
      question: asked.find(call => call.startsWith('docker run ') && call.includes(' psql ')),
    };
  }

  it('goes through a tunnel, and leaves the firewall alone', () => {
    const { status, said, asked, question } = run(['--az'], { PROD_DUMP_TUNNEL_PORT: '55432' });
    expect(status).toBe(1);
    expect(said).toContain('Going through the tunnel at port 55432; the firewall stays as it is');
    expect(said).toContain('me@example.test is subject to row-level security');
    expect(said).not.toContain('If you opened the production firewall');
    expect(asked.filter(call => /^curl|flexible-server/.test(call))).toEqual([]);
    // In the container, the server's name leads to this machine, and the certificate is still
    // checked for that name.
    expect(question).toContain(` --add-host ${HOST}:host-gateway `);
    expect(question).toContain(
      ` host=${HOST} port=55432 dbname=books user=me@example.test sslmode=verify-full sslrootcert=system `,
    );
  });

  it("shares this machine's network with the container on Linux, where the tunnel is only there", () => {
    const { question } = run(['--az'], { PROD_DUMP_TUNNEL_PORT: '55432', SYSTEM: 'Linux' });
    expect(question).toContain(` --network host --add-host ${HOST}:127.0.0.1 `);
  });

  it('without a tunnel, opens the firewall only while it asks', () => {
    const { said, asked, question } = run(['--az']);
    expect(said).toContain('me@example.test is subject to row-level security');
    const rules = asked.filter(call => call.includes('firewall-rule create'));
    expect(rules.map(rule => rule.match(/--start-ip-address (\S+)/)?.[1])).toEqual([
      '203.0.113.7',
      '192.0.2.1',
    ]);
    expect(question).toContain(` host=${HOST} port=5432 `);
    expect(question).not.toContain('--add-host');
  });

  it('refuses a port that is not one, before it asks anything', () => {
    const { status, said, asked } = run(['--az'], { PROD_DUMP_TUNNEL_PORT: 'open' });
    expect(status).toBe(1);
    expect(said).toContain('PROD_DUMP_TUNNEL_PORT is not a port: open');
    expect(asked).toEqual([]);
  });
});
