// CommonJS twin of `../src/env-files.ts`, for the `.cjs` scripts that plain `node` runs. Same
// behaviour, checked by `src/__tests__/env-files.test.ts`, which runs every case against both.
'use strict';

const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');

const VARIABLE_NAME = /^[\w.-]+$/;

/**
 * @param {string | readonly string[]} paths
 * @param {NodeJS.ProcessEnv} [target]
 * @returns {Record<string, string>}
 */
function loadEnvFiles(paths, target = process.env) {
  /** @type {Record<string, string>} */
  const parsed = {};
  for (const path of typeof paths === 'string' ? [paths] : paths) {
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    // A byte-order mark would otherwise become part of the first variable's name.
    for (const [name, value] of Object.entries(parseEnv(text.replace(/^\uFEFF/, '')))) {
      if (value !== undefined && VARIABLE_NAME.test(name) && parsed[name] === undefined) {
        parsed[name] = value;
      }
    }
  }
  for (const [name, value] of Object.entries(parsed)) {
    if (target[name] === undefined) {
      target[name] = value;
    }
  }
  return parsed;
}

module.exports = { loadEnvFiles };
