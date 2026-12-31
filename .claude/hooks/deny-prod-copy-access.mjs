#!/usr/bin/env node
// PreToolUse hook for every tool that runs a shell command in a Claude Code session
// (.claude/settings.json): Bash, PowerShell, Monitor and the desktop app's terminal tool. Each
// one hands over its command line as `tool_input.command`.
//
// `yarn db:fetch-prod` (scripts/fetch-prod-db.sh) restores production into local databases named
// accounter_prod_YYYYMMDD_HHMM. They hold real customer and bank data, and they sit on the same
// local server, behind the same well-known password, as the dev database that sessions use all
// the time. Whatever a session reads from one goes into the conversation. So this hook denies
// any command that names a copy. Asking first would not help: once the command runs, its output
// is already in the conversation. A person who means to query a copy runs the command themselves.
//
// The one exception is dropping a copy on its own (`yarn db:fetch-prod drop <name>`, or the
// script directly): it reads nothing and removes data. The whole command has to be that and
// nothing else, so it cannot carry a query along with it.
//
// It also denies fetching a copy with --az. That signs in to production with the person's own Azure
// login and asks nothing on the way, so a session could do it alone. The other ways to fetch wait
// for the database password, which the person types.
//
// It errs towards denying: a command that only mentions a copy's name inside a string (a grep
// pattern, a commit message) is denied too. Claude's file tools (Read, Edit, and Grep where a
// session has it) do not run through this hook, so working on the script and its guide is
// unaffected. It stays silent, exit 0, on any input it does not understand.
//
// What it cannot see: a server or script that the person pointed at a copy (POSTGRES_DB in their
// environment), and a query that builds the name instead of spelling it. It is a guard against a
// session reaching a copy in passing, not against a determined one.
import { readFileSync } from 'node:fs';

const COPY_NAME = /accounter_prod_/i;
const DROP_ONE_COPY =
  /^\s*(?:yarn db:fetch-prod|(?:bash )?(?:\.\/)?scripts\/fetch-prod-db\.sh) drop accounter_prod_\d{8}_\d{4}\s*$/;
const FETCH_WITH_AZ = /(?:db:fetch-prod|fetch-prod-db\.sh)\b[^\n;&|]*[\s"']--az\b/;

function commandFromPayload() {
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    const command = payload?.tool_input?.command;
    return typeof command === 'string' ? command : '';
  } catch {
    return '';
  }
}

function reasonToDeny(command) {
  if (FETCH_WITH_AZ.test(command)) {
    return (
      "This command copies the production database with the person's own Azure login, and opens " +
      "production's firewall while it does. A person starts that themselves, in a terminal. " +
      'See docs/operations/prod-db-local-copy.md.'
    );
  }
  if (COPY_NAME.test(command) && !DROP_ONE_COPY.test(command)) {
    return (
      'This command names a local copy of the production database (accounter_prod_*). ' +
      'Copies hold real customer and bank data, and what a command reads from one goes into ' +
      'this conversation, so Claude sessions do not run commands against them. If the person ' +
      'wants it run, they run it themselves. To work on the files that mention copies, use ' +
      "Claude's file tools (Read, Edit) instead of a shell command. " +
      'See docs/operations/prod-db-local-copy.md.'
    );
  }
  return undefined;
}

const permissionDecisionReason = reasonToDeny(commandFromPayload());

if (permissionDecisionReason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason,
      },
    }),
  );
}
