#!/usr/bin/env node
/**
 * Checks what Fallow accepts silently in `.fallowrc.json`:
 * a zone without a rule may import everything, and a package needs a zone for all of its files.
 * Also checks that every published package is in its `publicPackages` and `bannedDependencies`.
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
 * Gaps in the package boundaries. Only the presence of an entry in `bannedDependencies` counts, not which zones it bans
 *
 * @param {{zones: Array<{name: string, patterns: string[]}>, rules: Array<{from: string}>, packages: string[], publishedNames?: string[], publicPackages?: string[], bannedDependencies?: Record<string, unknown>}} boundaries the lists of the Fallow configuration, the folder names of all packages and the npm names of the published ones
 * @returns {string[]} problems, empty if every zone has a rule, every package a zone and every published package its entries
 */
export function checkBoundaries({zones, rules, packages, publishedNames = [], publicPackages = [], bannedDependencies = {}}) {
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
    ...publishedNames
      .filter(name => !publicPackages.includes(name))
      .map(name => `Published package ${name} is not in publicPackages of .fallowrc.json`),
    ...publishedNames
      .filter(name => !Object.hasOwn(bannedDependencies, name))
      .map(name => `Published package ${name} has no entry in bannedDependencies of .fallowrc.json, so any package may depend on it`),
  ];
}

/**
 * Lists of the Fallow configuration, throws if there are no zones or rules to check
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

  const {publicPackages, bannedDependencies} = config;
  return {
    zones,
    rules,
    publicPackages,
    bannedDependencies,
  };
}

/**
 * Names of the folders in `packages/` that hold a package, not e.g. the leftovers of a removed one
 */
function packageFolders() {
  return readdirSync('packages').filter(folder => existsSync(`packages/${folder}/package.json`));
}

/**
 * Name under which npm publishes the package of a folder, undefined if it is private
 */
function publishedName(folder) {
  const manifestFile = `packages/${folder}/package.json`;
  try {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    return manifest.private === true ? undefined : manifest.name ?? folder;
  } catch (error) {
    throw new Error(`Cannot read ${manifestFile}: ${error.message}`, {cause: error});
  }
}

function main() {
  const packages = packageFolders();
  const publishedNames = packages.map(folder => publishedName(folder)).filter(name => name !== undefined);
  const problems = checkBoundaries({...readBoundaries(), packages, publishedNames});
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }

    return 1;
  }

  console.log('Every zone has a rule, every package a zone and every published package its entries in publicPackages and bannedDependencies');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
