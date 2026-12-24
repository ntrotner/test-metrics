#!/usr/bin/env node
/**
 * Checks what Fallow accepts silently in the `boundaries` of `.fallowrc.json`:
 * a zone without a rule may import everything, and a package needs a zone for all of its files.
 *
 * Usage: node scripts/check-boundaries.mjs, from the root of the repository
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import process from 'node:process';
import {
  pathToFileURL,
} from 'node:url';

const configFile = '.fallowrc.json';

/**
 * Gaps in the package boundaries
 *
 * @param {{zones: Array<{name: string, patterns: string[]}>, rules: Array<{from: string}>, packages: string[]}} boundaries zones and rules of the Fallow configuration and the folder names of the packages
 * @returns {string[]} problems, empty if every zone has a rule and every package a zone
 */
export function checkBoundaries({zones, rules, packages}) {
  const restricted = new Set(rules.map(rule => rule.from));
  const patterns = new Set(zones.flatMap(zone => zone.patterns));

  return [
    ...zones
      .filter(zone => !restricted.has(zone.name))
      .map(zone => `Zone ${zone.name} has no rule in boundaries.rules, so it may import everything`),
    // Only the pattern of the whole folder counts, as a narrower zone leaves the other files of the package without one
    ...packages
      .filter(folder => !patterns.has(`packages/${folder}/**`))
      .map(folder => `Package packages/${folder} has no zone with the pattern packages/${folder}/** in boundaries.zones`),
  ];
}

/**
 * Zones and rules of the Fallow configuration, throws if there are none to check
 */
function readBoundaries() {
  let config;
  try {
    config = JSON.parse(readFileSync(configFile, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${configFile}: ${error.message}`, {cause: error});
  }

  const {zones, rules} = config.boundaries ?? {};
  if (!Array.isArray(zones) || !Array.isArray(rules)) {
    throw new TypeError(`${configFile} has no boundaries.zones or no boundaries.rules`);
  }

  return {zones, rules};
}

/**
 * Names of the folders in `packages/` that hold a package, not e.g. the leftovers of a removed one
 */
function packageFolders() {
  return readdirSync('packages').filter(folder => existsSync(`packages/${folder}/package.json`));
}

function main() {
  const problems = checkBoundaries({...readBoundaries(), packages: packageFolders()});
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }

    return 1;
  }

  console.log('Every zone has a rule and every package a zone');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
