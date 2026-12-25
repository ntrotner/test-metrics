import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  it,
} from 'node:test';
import {
  checkBaselines,
} from './check-baselines.mjs';

const secrets = ['otherToken', 'seededToken'];
let folder;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'check-baselines-'));
  fs.mkdirSync(path.join(folder, 'a.spec.ts-clean-run'));
  fs.mkdirSync(path.join(folder, 'pages'));
  fs.writeFileSync(path.join(folder, 'pages', 'secrets.html'), 'seededToken');
});

afterEach(() => {
  fs.rmSync(folder, {recursive: true, force: true});
});

describe('checkBaselines', () => {
  it('should accept the expected files only', () => {
    assert.deepEqual(checkBaselines(folder, {files: {}, secrets}), []);

    fs.writeFileSync(path.join(folder, 'a.spec.ts-clean-run', 'opens.json'), 'a');

    assert.deepEqual(checkBaselines(folder, {files: {'a.spec.ts-clean-run/opens.json': 'a'}, secrets}), []);
    assert.deepEqual(checkBaselines(folder, {files: {}, secrets}), ['a.spec.ts-clean-run/opens.json has to be missing']);
  });

  it('should fail on a missing file and on another text', () => {
    fs.writeFileSync(path.join(folder, 'a.spec.ts-clean-run', 'opens.json'), 'a');

    assert.deepEqual(checkBaselines(folder, {files: {'a.spec.ts-clean-run/opens.json': 'b', 'b.spec.ts-clean-run/opens.json': 'a'}, secrets}), [
      'b.spec.ts-clean-run/opens.json is missing',
      'a.spec.ts-clean-run/opens.json has another text than expected',
    ]);
  });

  it('should fail on a secret without printing it', () => {
    fs.writeFileSync(path.join(folder, 'a.spec.ts-clean-run', 'opens.json'), 'got seededToken');

    assert.deepEqual(checkBaselines(folder, {files: {'a.spec.ts-clean-run/opens.json': 'got seededToken'}, secrets}), ['a.spec.ts-clean-run/opens.json holds secret 2']);
  });
});
