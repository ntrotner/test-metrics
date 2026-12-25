import assert from 'node:assert/strict';
import {
  spawnSync,
} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  tmpdir,
} from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  afterEach,
  beforeEach,
  describe,
  it,
} from 'node:test';
import {
  fileURLToPath,
} from 'node:url';
import {
  checkBoundaries,
} from './check-boundaries.mjs';

const script = fileURLToPath(new URL('check-boundaries.mjs', import.meta.url));
const coreZone = {name: 'core', patterns: ['packages/core/**']};

/**
 * Run the script as `pnpm run lint:root` does, from the root of a workspace
 *
 * @param {string} root folder that holds `.fallowrc.json` and `packages/`
 */
function runCli(root) {
  return spawnSync(process.execPath, [script], {cwd: root, encoding: 'utf8'});
}

describe('checkBoundaries', () => {
  it('accepts packages whose zones all have a rule', () => {
    assert.deepEqual(checkBoundaries({zones: [coreZone], rules: [{from: 'core', allow: []}], packages: ['core']}), []);
  });

  it('reports a zone without a rule, also if another rule allows it', () => {
    const zones = [coreZone, {name: 'presenters', patterns: ['packages/presenters/**']}];
    const rules = [{from: 'presenters', allow: ['core']}];

    assert.deepEqual(checkBoundaries({zones, rules, packages: ['core', 'presenters']}), ['Zone core has no rule in boundaries.rules, so it may import everything']);
  });

  it('reports a package without a zone', () => {
    const problems = checkBoundaries({zones: [coreZone], rules: [{from: 'core'}], packages: ['core', 'seed']});

    assert.deepEqual(problems, ['Package packages/seed has no zone with the pattern packages/seed/** in boundaries.zones']);
  });

  it('reports a package that only has a narrower zone', () => {
    const zones = [{name: 'core-tests', patterns: ['packages/core/src/**/*.spec.ts', 'packages/core/src/fixtures.ts']}];

    assert.deepEqual(checkBoundaries({zones, rules: [{from: 'core-tests'}], packages: ['core']}), ['Package packages/core has no zone with the pattern packages/core/** in boundaries.zones']);
  });

  it('reports a published package missing from publicPackages by its exact name', () => {
    const problems = checkBoundaries({
      zones: [coreZone],
      rules: [{from: 'core'}],
      packages: ['core'],
      publishedNames: ['reporter', 'reporter-extra'],
      publicPackages: ['reporter'],
      bannedDependencies: {reporter: {}, 'reporter-extra': {}},
    });

    assert.deepEqual(problems, ['Published package reporter-extra is not in publicPackages of .fallowrc.json']);
  });

  it('reports a published package without an entry in bannedDependencies', () => {
    const problems = checkBoundaries({
      zones: [coreZone],
      rules: [{from: 'core'}],
      packages: ['core'],
      publishedNames: ['reporter', 'constructor'],
      publicPackages: ['reporter', 'constructor'],
      bannedDependencies: {reporter: {}},
    });

    assert.deepEqual(problems, ['Published package constructor has no entry in bannedDependencies of .fallowrc.json, so any package may depend on it']);
  });
});

describe('check-boundaries CLI', () => {
  let workspace;

  /**
   * @param {string} content text of the `.fallowrc.json` of the temporary workspace
   */
  function writeConfig(content) {
    writeFileSync(path.join(workspace, '.fallowrc.json'), content);
  }

  /**
   * @param {string} folder name of the package folder in the temporary workspace
   * @param {string} manifest text of its package.json
   */
  function writePackage(folder, manifest) {
    mkdirSync(path.join(workspace, 'packages', folder), {recursive: true});
    writeFileSync(path.join(workspace, 'packages', folder, 'package.json'), manifest);
  }

  beforeEach(() => {
    workspace = mkdtempSync(path.join(tmpdir(), 'check-boundaries-'));
    writePackage('core', '{"name": "@test-metrics/core", "private": true}');
  });

  afterEach(() => {
    rmSync(workspace, {recursive: true, force: true});
  });

  // CI runs this spec but not lint:root, so this is what checks the boundaries of a pull request
  it('finds no problem in this repository', () => {
    const result = runCli(fileURLToPath(new URL('..', import.meta.url)));

    assert.equal(result.stderr, '');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Every zone has a rule, every package a zone and every published package its entries/);
  });

  it('fails with every problem, ignoring a folder without a package.json', () => {
    mkdirSync(path.join(workspace, 'packages', 'leftover'));
    writeConfig(JSON.stringify({boundaries: {zones: [{name: 'other', patterns: ['packages/other/**']}], rules: []}}));

    const result = runCli(workspace);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Zone other has no rule/);
    assert.match(result.stderr, /Package packages\/core has no zone/);
    assert.doesNotMatch(result.stderr, /leftover/);
  });

  it('fails for every published package missing from the Fallow lists, by name or else by folder', () => {
    writePackage('reporter', '{"name": "playwright-reporter", "private": false}');
    writePackage('unnamed', '{}');
    writeConfig(JSON.stringify({
      boundaries: {
        zones: [coreZone, {name: 'published', patterns: ['packages/reporter/**', 'packages/unnamed/**']}],
        rules: [{from: 'core'}, {from: 'published'}],
      },
    }));

    const result = runCli(workspace);

    assert.equal(result.status, 1);
    assert.deepEqual(result.stderr.trim().split('\n'), [
      'Published package playwright-reporter is not in publicPackages of .fallowrc.json',
      'Published package unnamed is not in publicPackages of .fallowrc.json',
      'Published package playwright-reporter has no entry in bannedDependencies of .fallowrc.json, so any package may depend on it',
      'Published package unnamed has no entry in bannedDependencies of .fallowrc.json, so any package may depend on it',
    ]);
  });

  it('fails on a missing configuration', () => {
    const result = runCli(workspace);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot read \.fallowrc\.json: ENOENT/);
  });

  it('fails on a configuration that is no JSON', () => {
    writeConfig('{"boundaries": ');

    const result = runCli(workspace);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot read \.fallowrc\.json: .*JSON/);
  });

  for (const manifest of ['{"name": ', 'null']) {
    it(`fails on an invalid package.json: ${manifest}`, () => {
      writePackage('reporter', manifest);
      writeConfig(JSON.stringify({boundaries: {zones: [coreZone], rules: [{from: 'core'}]}}));

      const result = runCli(workspace);

      assert.equal(result.status, 1);
      assert.match(result.stderr, /Cannot read packages\/reporter\/package\.json: ./);
    });
  }

  for (const config of [{}, {boundaries: {rules: []}}, {boundaries: {zones: [coreZone]}}]) {
    it(`fails without zones or rules: ${JSON.stringify(config)}`, () => {
      writeConfig(JSON.stringify(config));

      const result = runCli(workspace);

      assert.equal(result.status, 1);
      assert.match(result.stderr, /\.fallowrc\.json has no boundaries\.zones or no boundaries\.rules/);
    });
  }
});
