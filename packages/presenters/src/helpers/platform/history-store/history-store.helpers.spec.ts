import {
  execFileSync,
} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  gitBranchHistoryStore,
} from '.';

/**
 * Trimmed output of a git command run outside any repository
 */
function gitOutput(arguments_: string[], cwd?: string): string {
  return execFileSync('git', arguments_, {encoding: 'utf8', cwd}).trim();
}

/**
 * Push one commit to the branch of the remote with the given files under `performance-history/`
 */
function seedBranch(sandbox: string, remoteUrl: string, branch: string): void {
  const work = path.join(sandbox, 'seed');
  gitOutput(['clone', '--quiet', remoteUrl, work]);
  gitOutput(['checkout', '--quiet', '--orphan', branch], work);
  fs.mkdirSync(path.join(work, 'performance-history', 'nested'), {recursive: true});
  fs.writeFileSync(path.join(work, 'performance-history', 'run-1.json'), '{"run":1}');
  fs.writeFileSync(path.join(work, 'performance-history', 'run-2.json'), '{"run":2}');
  fs.writeFileSync(path.join(work, 'performance-history', 'nested', 'deep.json'), '{}');
  fs.symlinkSync('/etc/hostname', path.join(work, 'performance-history', 'link.json'));
  fs.writeFileSync(path.join(work, 'outside.json'), '{}');
  gitOutput(['add', '-A'], work);
  gitOutput(['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', 'commit', '--quiet', '-m', 'seed'], work);
  gitOutput(['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], work);
}

describe('Git branch history store', () => {
  let sandbox: string;
  let remoteUrl: string;

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'history-store-spec-'));
    fs.mkdirSync(path.join(sandbox, 'tmp'));
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('TMPDIR', path.join(sandbox, 'tmp'));
    gitOutput(['init', '--quiet', '--bare', path.join(sandbox, 'remote.git')]);
    remoteUrl = `file://${path.join(sandbox, 'remote.git')}`;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(sandbox, {recursive: true, force: true});
  });

  it('should reject a branch name git could read as something else', () => {
    expect(() => gitBranchHistoryStore({branch: '-delete'})).toThrow('gitBranchHistoryStore: invalid branch "-delete"');
    expect(() => gitBranchHistoryStore({branch: 'history/../main'})).toThrow('gitBranchHistoryStore: invalid branch "history/../main"');
    expect(() => gitBranchHistoryStore({branch: 'history.lock'})).toThrow('gitBranchHistoryStore: invalid branch "history.lock"');
    expect(() => gitBranchHistoryStore({branch: 'history/'})).toThrow('gitBranchHistoryStore: invalid branch "history/"');
    expect(() => gitBranchHistoryStore({branch: 'his tory'})).toThrow('gitBranchHistoryStore: invalid branch "his tory"');
  });

  it('should reject a branch name git check-ref-format refuses', () => {
    expect(() => gitBranchHistoryStore({branch: 'history//runs'})).toThrow('gitBranchHistoryStore: invalid branch "history//runs"');
    expect(() => gitBranchHistoryStore({branch: 'history/.runs'})).toThrow('gitBranchHistoryStore: invalid branch "history/.runs"');
    expect(() => gitBranchHistoryStore({branch: 'history.lock/runs'})).toThrow('gitBranchHistoryStore: invalid branch "history.lock/runs"');
  });

  it('should accept the branch names git accepts', () => {
    const branches = ['performance-history', 'ci/perf.history', 'v2/runs-1'];

    expect(branches.map(branch => gitOutput(['check-ref-format', '--branch', branch]))).toStrictEqual(branches);
    expect(branches.map(branch => typeof gitBranchHistoryStore({branch}).pull)).toStrictEqual(['function', 'function', 'function']);
  });

  it('should reject a remote that git would read as an option', () => {
    expect(() => gitBranchHistoryStore({branch: 'history', remote: '--upload-pack=touch /tmp/pwned'})).toThrow('gitBranchHistoryStore: invalid remote "--upload-pack=touch /tmp/pwned"');
    expect(() => gitBranchHistoryStore({branch: 'history', remote: ''})).toThrow('gitBranchHistoryStore: invalid remote ""');
  });

  it('should reject a path that leaves the clone', () => {
    expect(() => gitBranchHistoryStore({branch: 'history', path: '../outside'})).toThrow('gitBranchHistoryStore: invalid path "../outside"');
    expect(() => gitBranchHistoryStore({branch: 'history', path: 'runs/../../outside'})).toThrow('gitBranchHistoryStore: invalid path "runs/../../outside"');
    expect(() => gitBranchHistoryStore({branch: 'history', path: '/etc'})).toThrow('gitBranchHistoryStore: invalid path "/etc"');
    expect(() => gitBranchHistoryStore({branch: 'history', path: '.'})).toThrow('gitBranchHistoryStore: invalid path "."');
    expect(() => gitBranchHistoryStore({branch: 'history', path: '.git/hooks'})).toThrow('gitBranchHistoryStore: invalid path ".git/hooks"');
  });

  it('should pull nothing from a branch that does not exist yet and remove its clone', async () => {
    const directory = path.join(sandbox, 'history');

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).pull(directory);

    expect({history: fs.readdirSync(directory), temporary: fs.readdirSync(path.join(sandbox, 'tmp'))}).toStrictEqual({history: [], temporary: []});
  });

  it('should copy the plain files of the history folder and keep the local ones', async () => {
    seedBranch(sandbox, remoteUrl, 'performance-history');
    const directory = path.join(sandbox, 'history');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'local.json'), '{"local":true}');

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).pull(directory);

    expect({
      history: fs.readdirSync(directory).toSorted(),
      record: fs.readFileSync(path.join(directory, 'run-2.json'), 'utf8'),
      temporary: fs.readdirSync(path.join(sandbox, 'tmp')),
    }).toStrictEqual({history: ['local.json', 'run-1.json', 'run-2.json'], record: '{"run":2}', temporary: []});
  });

  it('should pull a branch whose history folder is missing as empty', async () => {
    seedBranch(sandbox, remoteUrl, 'performance-history');
    const directory = path.join(sandbox, 'history');

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl, path: 'elsewhere'}).pull(directory);

    expect(fs.readdirSync(directory)).toStrictEqual([]);
  });

  it('should leave the checkout of the user untouched', async () => {
    const status = gitOutput(['status', '--porcelain']);
    seedBranch(sandbox, remoteUrl, 'performance-history');

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).pull(path.join(sandbox, 'history'));

    expect({status: gitOutput(['status', '--porcelain']), branches: gitOutput(['branch', '--list', 'performance-history'])}).toStrictEqual({status, branches: ''});
  });

  it('should reject a remote name the repository does not know without leaving a clone behind', async () => {
    const pull = gitBranchHistoryStore({branch: 'performance-history', remote: 'no-such-remote-for-history'}).pull(path.join(sandbox, 'history'));

    await expect(pull).rejects.toThrow('gitBranchHistoryStore: git remote failed');
    expect(fs.readdirSync(path.join(sandbox, 'tmp'))).toStrictEqual([]);
  });

  it('should reject an unreachable remote with its URL credentials redacted', async () => {
    const pull = gitBranchHistoryStore({branch: 'performance-history', remote: `file://user:secret-token@${path.join(sandbox, 'missing.git')}`}).pull(path.join(sandbox, 'history'));

    await expect(pull).rejects.toThrow('gitBranchHistoryStore: git ls-remote failed');
    await expect(pull).rejects.not.toThrow('secret-token');
  });
});
