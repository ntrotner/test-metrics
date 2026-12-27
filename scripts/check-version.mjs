#!/usr/bin/env node
/**
 * Checks the version a manual release is about to publish:
 * a valid semantic version, greater than the newest git tag of the package and not on npm yet.
 * Inside a GitHub workflow it also writes the outputs `tag`, the tag of the release, and `previous-tag`,
 * the newest one before it, which is empty for the first release.
 *
 * Usage: node scripts/check-version.mjs <package> <version>
 */
import {
  execFileSync,
} from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  pathToFileURL,
} from 'node:url';

const packagesDir = path.join(import.meta.dirname, '..', 'packages');

// https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string
const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][\da-zA-Z-]*))*))?(?:\+([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?$/;

/**
 * @param {string} version
 * @returns {{core: number[], prerelease: string[]} | undefined} parsed version, undefined if it is no semantic version
 */
function parse(version) {
  const match = semverPattern.exec(version);
  if (!match) {
    return undefined;
  }

  return {
    core: [match[1], match[2], match[3]].map(Number),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Precedence of two prerelease identifiers: numeric ones compare numerically and rank below alphanumeric ones
 *
 * @param {string} a
 * @param {string} b
 */
function compareIdentifier(a, b) {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) {
    return Number(a) - Number(b);
  }

  if (aNumeric !== bNumeric) {
    return aNumeric ? -1 : 1;
  }

  return a < b ? -1 : (a > b ? 1 : 0);
}

/**
 * Semver precedence of two parsed versions, build metadata ignored
 *
 * @param {{core: number[], prerelease: string[]}} a
 * @param {{core: number[], prerelease: string[]}} b
 * @returns {number} negative if a < b, 0 if equal, positive if a > b
 */
function compare(a, b) {
  for (let index = 0; index < 3; index++) {
    if (a.core[index] !== b.core[index]) {
      return a.core[index] - b.core[index];
    }
  }

  // A version without prerelease ranks above the same version with one
  if (a.prerelease.length === 0 || b.prerelease.length === 0) {
    return b.prerelease.length - a.prerelease.length;
  }

  for (let index = 0; index < Math.min(a.prerelease.length, b.prerelease.length); index++) {
    const order = compareIdentifier(a.prerelease[index], b.prerelease[index]);
    if (order !== 0) {
      return order;
    }
  }

  return a.prerelease.length - b.prerelease.length;
}

/**
 * What the tags of a package start with: the reporter keeps the `v<version>` it had as the only package,
 * every other package is tagged `<name>@<version>`
 *
 * @param {string} packageName name of the package on npm
 * @returns {string} prefix of the version in the tag
 */
export function tagPrefix(packageName) {
  return packageName === 'playwright-performance-reporter' ? 'v' : `${packageName}@`;
}

/**
 * Newest tag of a package, undefined if there is none
 *
 * @param {string[]} tags git tags of the repository, those of other packages included
 * @param {string} prefix what the tags of the package start with
 * @returns {{tag: string, version: {core: number[], prerelease: string[]}} | undefined} tag and its parsed version
 */
export function newestTag(tags, prefix) {
  let newest;
  for (const tag of tags) {
    const tagVersion = tag.startsWith(prefix) ? parse(tag.slice(prefix.length)) : undefined;
    if (tagVersion && (!newest || compare(tagVersion, newest.version) > 0)) {
      newest = {tag, version: tagVersion};
    }
  }

  return newest;
}

/**
 * Problems that forbid releasing the candidate
 *
 * @param {string} candidate version to release, without the prefix of its tag
 * @param {{prefix: string, tags: string[], published: string[]}} state prefix of the package's tags, git tags of the repository and versions of the package on npm
 * @returns {string[]} problems, empty if the candidate can be released
 */
export function checkVersion(candidate, {prefix, tags, published}) {
  const version = parse(candidate);
  if (!version) {
    return [`${candidate} is not a valid semantic version`];
  }

  const newest = newestTag(tags, prefix);
  if (newest && compare(version, newest.version) <= 0) {
    return [`${candidate} is not greater than the newest tag ${newest.tag}`];
  }

  if (published.includes(candidate)) {
    return [`${candidate} is already published on npm`];
  }

  return [];
}

/**
 * What the release workflow needs to know about the tags, as lines of a `GITHUB_OUTPUT` file
 *
 * @param {string} candidate version to release, without the prefix of its tag
 * @param {{prefix: string, tags: string[]}} state prefix of the package's tags and git tags of the repository, without the one of the candidate
 * @returns {string} the outputs `tag` and `previous-tag`, the latter empty for a first release
 */
export function releaseOutputs(candidate, {prefix, tags}) {
  return `tag=${prefix}${candidate}\nprevious-tag=${newestTag(tags, prefix)?.tag ?? ''}\n`;
}

/**
 * Whether the workspace has a package of this name that is meant for npm
 *
 * @param {string} packageName name of the package and of its folder in `packages/`
 */
function isPublicPackage(packageName) {
  const manifestFile = path.join(packagesDir, packageName, 'package.json');
  if (!existsSync(manifestFile)) {
    return false;
  }

  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  return manifest.name === packageName && manifest.private !== true;
}

/**
 * Versions of the package on npm, empty if the package was never published
 *
 * @param {string} packageName name of the package on npm
 */
function publishedVersions(packageName) {
  try {
    const output = execFileSync('npm', ['view', packageName, 'versions', '--json'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
    const versions = JSON.parse(output);
    return Array.isArray(versions) ? versions : [versions];
  } catch (error) {
    if (String(error.stdout ?? '').includes('E404') || String(error.stderr ?? '').includes('E404')) {
      return [];
    }

    throw error;
  }
}

/**
 * Problems of the candidate; the local checks run first, so an invalid input fails without the npm lookup
 *
 * @param {string} packageName name of the package on npm
 * @param {string} candidate version to release
 * @param {{prefix: string, tags: string[]}} state prefix of the package's tags and git tags of the repository
 */
function findProblems(packageName, candidate, state) {
  const problems = checkVersion(candidate, {...state, published: []});
  return problems.length > 0 ? problems : checkVersion(candidate, {...state, published: publishedVersions(packageName)});
}

function main(args) {
  const [packageName, candidate] = args;
  if (!packageName || !candidate) {
    console.error('Usage: node scripts/check-version.mjs <package> <version>');
    return 1;
  }

  if (!isPublicPackage(packageName)) {
    console.error(`${packageName} is no published package of this workspace`);
    return 1;
  }

  const tags = execFileSync('git', ['tag', '--list'], {encoding: 'utf8'}).split('\n').filter(Boolean);
  const state = {prefix: tagPrefix(packageName), tags};
  const problems = findProblems(packageName, candidate, state);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    return 1;
  }

  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    appendFileSync(outputFile, releaseOutputs(candidate, state));
  }

  console.log(`${packageName} ${candidate} can be released`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
