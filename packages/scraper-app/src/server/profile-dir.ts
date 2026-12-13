import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where a Payoneer browser profile may be kept.
 *
 * The profile holds the Payoneer session's cookies, unencrypted. A relative path is resolved
 * against the folder the server was started in — for this app, a checkout of the repository — so
 * `Users/me/.accounter/payoneer-profile` (a full path missing its leading slash) quietly puts the
 * session inside the git working tree, untracked and one `git add .` away from a commit. Node
 * does not expand `~` either, so `~/payoneer` becomes a folder literally named `~` there.
 *
 * So a folder is accepted only when it is absolute after expanding a leading `~`, and not inside
 * the repository checkout the server runs from.
 */

export type ProfileDirCheck = { ok: true; path: string } | { ok: false; message: string };

export type ProfileDirContext = {
  homeDir: string;
  /** Folders the profile must not be in: the repository checkout the server runs from. */
  protectedDirs: string[];
};

/** The closest folder at or above `start` holding a `.git` entry, if any. */
function repositoryRoot(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function isInside(dir: string, candidate: string): boolean {
  const rel = relative(resolve(dir), resolve(candidate));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * The folders a profile must stay out of, for the running server: the repository the server runs
 * in and the one its code is in (the same checkout, normally). A repository that holds the home
 * folder itself (dotfiles kept in git) is left out, as it would refuse every folder under home.
 */
export function defaultProfileDirContext(): ProfileDirContext {
  const homeDir = homedir();
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const protectedDirs = [repositoryRoot(process.cwd()), repositoryRoot(moduleDir)].filter(
    (dir): dir is string => !!dir && !isInside(dir, homeDir),
  );
  return { homeDir, protectedDirs: [...new Set(protectedDirs)] };
}

/**
 * Checks a browser profile folder and returns it as the absolute path to use, with a leading
 * `~` expanded. `raw` is expected to be non-empty; an empty folder means "no profile", which the
 * callers handle before asking.
 */
export function checkProfileDir(
  raw: string,
  context: ProfileDirContext = defaultProfileDirContext(),
): ProfileDirCheck {
  const value = raw.trim();
  const example = join(context.homeDir, '.accounter', 'payoneer-profile');

  let expanded = value;
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
    expanded = join(context.homeDir, value.slice(1));
  } else if (value.startsWith('~')) {
    return {
      ok: false,
      message: `Browser profile folder "${value}": only your own home folder can be written as "~". Use a full path, like ${example}.`,
    };
  }

  if (!isAbsolute(expanded)) {
    return {
      ok: false,
      message: `Browser profile folder "${value}" is not a full path, so it would be created inside the folder this app runs from. Use a full path, like ${example}.`,
    };
  }

  const path = resolve(expanded);
  const inside = context.protectedDirs.find(dir => isInside(dir, path));
  if (inside) {
    return {
      ok: false,
      message: `Browser profile folder "${value}" is inside ${inside}, the code checkout this app runs from. The folder holds your Payoneer session unencrypted: pick one outside it, like ${example}.`,
    };
  }

  return { ok: true, path };
}
