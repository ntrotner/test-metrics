import {
  execFileSync,
} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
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

/**
 * Push one commit to the branch of the remote whose `performance-history` is a symbolic link to a folder outside the
 * clone, and return that folder
 */
function seedLinkedHistory(sandbox: string, remoteUrl: string): string {
  const outside = path.join(sandbox, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.json'), '{"secret":true}');
  const work = path.join(sandbox, 'seed');
  gitOutput(['clone', '--quiet', remoteUrl, work]);
  gitOutput(['checkout', '--quiet', '--orphan', 'performance-history'], work);
  fs.symlinkSync(outside, path.join(work, 'performance-history'));
  gitOutput(['add', '-A'], work);
  gitOutput(['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', 'commit', '--quiet', '-m', 'seed'], work);
  gitOutput(['push', '--quiet', 'origin', 'HEAD:refs/heads/performance-history'], work);
  return outside;
}

/**
 * Files of the branch in the bare remote, sorted, and how many commits it has
 */
function remoteBranch(sandbox: string, branch: string): {files: string[]; commits: string} {
  const gitDirectory = `--git-dir=${path.join(sandbox, 'remote.git')}`;
  return {
    files: gitOutput([gitDirectory, 'ls-tree', '-r', '--name-only', branch]).split('\n').toSorted(),
    commits: gitOutput([gitDirectory, 'rev-list', '--count', branch]),
  };
}

/**
 * Branches of the bare remote, empty while nothing was pushed
 */
function remoteBranchNames(sandbox: string): string {
  return gitOutput([`--git-dir=${path.join(sandbox, 'remote.git')}`, 'branch', '--list']);
}

/**
 * Local history folder with the given records
 */
function writeRecords(sandbox: string, records: Record<string, string>): string {
  const directory = path.join(sandbox, 'history');
  fs.mkdirSync(directory, {recursive: true});
  for (const [name, content] of Object.entries(records)) {
    fs.writeFileSync(path.join(directory, name), content);
  }

  return directory;
}

/**
 * Checkout of the user, whose `origin` is the remote and which holds tokens the way actions/checkout stores them:
 * one for a third-party host, one scoped to the folder of the remote and one for every remote
 */
function userCheckout(sandbox: string, remoteUrl: string): string {
  const checkout = path.join(sandbox, 'checkout');
  gitOutput(['init', '--quiet', checkout]);
  gitOutput(['remote', 'add', 'origin', remoteUrl], checkout);
  gitOutput(['config', '--local', 'http.https://github.com/.extraheader', 'AUTHORIZATION: basic c2VjcmV0LXRva2Vu'], checkout);
  gitOutput(['config', '--local', `http.file://${sandbox}/.extraheader`, 'AUTHORIZATION: basic cmVtb3RlLXRva2Vu'], checkout);
  gitOutput(['config', '--local', 'http.extraheader', 'AUTHORIZATION: basic dW5zY29wZWQ'], checkout);
  return checkout;
}

/**
 * Make every `git init` copy the given hooks into the new repository, as the temporary clone gets no other hooks
 */
function installCloneHooks(sandbox: string, hooks: Record<string, string>): void {
  const templates = path.join(sandbox, 'templates');
  fs.mkdirSync(path.join(templates, 'hooks'), {recursive: true});
  for (const [name, script] of Object.entries(hooks)) {
    fs.writeFileSync(path.join(templates, 'hooks', name), `#!/bin/sh\n${script}\n`, {mode: 0o755});
  }

  vi.stubEnv('GIT_TEMPLATE_DIR', templates);
}

/**
 * Local config of the temporary clone, written by its post-commit hook into a file of the sandbox
 */
function recordCloneHeaders(sandbox: string): string {
  const headers = path.join(sandbox, 'clone-headers.txt');
  installCloneHooks(sandbox, {'post-commit': `git config --local --get-regexp extraheader > '${headers}'`});
  return headers;
}

/**
 * Make the bare remote run `script` before it accepts a push
 */
function installPreReceiveHook(sandbox: string, script: string): void {
  fs.writeFileSync(path.join(sandbox, 'remote.git', 'hooks', 'pre-receive'), `#!/bin/sh\n${script}\n`, {mode: 0o755});
}

/**
 * Let another writer win the race: a second clone commits `records` to the history folder, and the next push to the
 * remote finds the branch moved to that commit after the pusher fetched it, as when the other push lands first
 */
function raceWithOtherWriter(sandbox: string, remoteUrl: string, records: Record<string, string>): void {
  const otherWriter = path.join(sandbox, 'other-writer');
  gitOutput(['clone', '--quiet', '--branch', 'performance-history', remoteUrl, otherWriter]);
  for (const [name, content] of Object.entries(records)) {
    fs.writeFileSync(path.join(otherWriter, 'performance-history', name), content);
  }

  gitOutput(['add', '-A'], otherWriter);
  gitOutput(['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', 'commit', '--quiet', '-m', 'other writer'], otherWriter);
  gitOutput(['push', '--quiet', 'origin', 'HEAD:refs/heads/other-writer'], otherWriter);
  const marker = path.join(sandbox, 'raced');
  installPreReceiveHook(sandbox, [
    `if [ ! -e '${marker}' ]; then`,
    `  touch '${marker}'`,
    '  env -u GIT_QUARANTINE_PATH -u GIT_OBJECT_DIRECTORY -u GIT_ALTERNATE_OBJECT_DIRECTORIES git update-ref refs/heads/performance-history refs/heads/other-writer',
    'fi',
  ].join('\n'));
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
    vi.restoreAllMocks();
    execFileSync('chmod', ['-R', 'u+w', sandbox]);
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
    expect(() => gitBranchHistoryStore({branch: 'history.'})).toThrow('gitBranchHistoryStore: invalid branch "history."');
    expect(() => gitBranchHistoryStore({branch: 'history@{1}'})).toThrow('gitBranchHistoryStore: invalid branch "history@{1}"');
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

  it('should push the written records to a new orphan branch that a pull reads back', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}', 'local-only.json': '{}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});

    await store.push({directory, written: ['run-1.json'], deleted: []});
    const fresh = path.join(sandbox, 'fresh');
    await store.pull(fresh);

    expect({
      remote: remoteBranch(sandbox, 'performance-history'),
      pulled: fs.readdirSync(fresh),
      record: fs.readFileSync(path.join(fresh, 'run-1.json'), 'utf8'),
    }).toStrictEqual({
      remote: {files: ['performance-history/run-1.json'], commits: '1'},
      pulled: ['run-1.json'],
      record: '{"run":1}',
    });
  });

  it('should remove the deleted records from the branch and keep the others', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}', 'run-2.json': '{"run":2}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json', 'run-2.json'], deleted: []});
    writeRecords(sandbox, {'run-3.json': '{"run":3}'});

    await store.push({directory, written: ['run-3.json'], deleted: ['run-1.json', 'never-pushed.json']});

    expect(remoteBranch(sandbox, 'performance-history')).toStrictEqual({
      files: ['performance-history/run-2.json', 'performance-history/run-3.json'],
      commits: '2',
    });
  });

  it('should add no commit when the same records are pushed twice', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});

    await store.push({directory, written: ['run-1.json'], deleted: ['already-gone.json']});

    expect(remoteBranch(sandbox, 'performance-history')).toStrictEqual({files: ['performance-history/run-1.json'], commits: '1'});
  });

  it('should reject a written or deleted name that is a path, before it touches the remote', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});
    fs.writeFileSync(path.join(sandbox, 'escape.json'), '{}');
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});

    await expect(store.push({directory, written: ['../escape.json'], deleted: []})).rejects.toThrow('gitBranchHistoryStore: invalid file name "../escape.json"');
    await expect(store.push({directory, written: ['run-1.json'], deleted: ['../escape.json']})).rejects.toThrow('gitBranchHistoryStore: invalid file name "../escape.json"');
    await expect(store.push({directory, written: ['..'], deleted: []})).rejects.toThrow('gitBranchHistoryStore: invalid file name ".."');
    expect(remoteBranchNames(sandbox)).toBe('');
  });

  it('should reject a written record that does not exist, naming it, without leaving a clone behind', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    const push = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json', 'missing-run.json'], deleted: []});

    await expect(push).rejects.toThrow('gitBranchHistoryStore: written file "missing-run.json" does not exist');
    expect({temporary: fs.readdirSync(path.join(sandbox, 'tmp')), branches: remoteBranchNames(sandbox)}).toStrictEqual({temporary: [], branches: ''});
  });

  it('should do nothing for a change without written or deleted records', async () => {
    await gitBranchHistoryStore({branch: 'performance-history', remote: 'no-such-remote-for-history'}).push({directory: path.join(sandbox, 'history'), written: [], deleted: []});

    expect(remoteBranchNames(sandbox)).toBe('');
  });

  it('should push without touching the checkout of the user', async () => {
    const before = {status: gitOutput(['status', '--porcelain']), head: gitOutput(['rev-parse', 'HEAD']), branches: gitOutput(['branch', '--list'])};
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json'], deleted: []});

    expect({status: gitOutput(['status', '--porcelain']), head: gitOutput(['rev-parse', 'HEAD']), branches: gitOutput(['branch', '--list'])}).toStrictEqual(before);
  });

  it('should remove its clone after a push that succeeds and after one the remote rejects', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{}', 'run-2.json': '{}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});
    const afterSuccess = fs.readdirSync(path.join(sandbox, 'tmp'));
    fs.writeFileSync(path.join(sandbox, 'remote.git', 'hooks', 'pre-receive'), '#!/bin/sh\necho rejected by policy >&2\nexit 1\n', {mode: 0o755});

    await expect(store.push({directory, written: ['run-2.json'], deleted: []})).rejects.toThrow('gitBranchHistoryStore: git push failed');
    expect({afterSuccess, afterFailure: fs.readdirSync(path.join(sandbox, 'tmp'))}).toStrictEqual({afterSuccess: [], afterFailure: []});
  });

  it('should rebase onto a writer that pushed first and keep the records of both', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}', 'run-2.json': '{"run":2}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});
    raceWithOtherWriter(sandbox, remoteUrl, {'run-other.json': '{"run":"other"}'});

    await store.push({directory, written: ['run-2.json'], deleted: []});

    expect(remoteBranch(sandbox, 'performance-history')).toStrictEqual({
      files: ['performance-history/run-1.json', 'performance-history/run-2.json', 'performance-history/run-other.json'],
      commits: '3',
    });
  });

  it('should abort the rebase and reject when the writer that pushed first wrote the same record differently', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}', 'run-2.json': '{"run":2}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});
    raceWithOtherWriter(sandbox, remoteUrl, {'run-2.json': '{"run":"other"}'});

    await expect(store.push({directory, written: ['run-2.json'], deleted: []})).rejects.toThrow('gitBranchHistoryStore: git rebase failed');
    expect({
      remote: remoteBranch(sandbox, 'performance-history'),
      temporary: fs.readdirSync(path.join(sandbox, 'tmp')),
    }).toStrictEqual({
      remote: {files: ['performance-history/run-1.json', 'performance-history/run-2.json'], commits: '2'},
      temporary: [],
    });
  });

  it('should reject a push to a read-only remote without credentials in the error and still pull from it', async () => {
    seedBranch(sandbox, remoteUrl, 'performance-history');
    const checkout = userCheckout(sandbox, remoteUrl);
    vi.spyOn(process, 'cwd').mockReturnValue(checkout);
    execFileSync('chmod', ['-R', 'a-w', path.join(sandbox, 'remote.git')]);
    const directory = writeRecords(sandbox, {'run-3.json': '{"run":3}'});
    const store = gitBranchHistoryStore({branch: 'performance-history'});

    const push = store.push({directory, written: ['run-3.json'], deleted: []});

    await expect(push).rejects.toThrow('gitBranchHistoryStore: git push failed');
    await expect(push).rejects.not.toThrow(/secret-token|c2VjcmV0LXRva2Vu|cmVtb3RlLXRva2Vu|dW5zY29wZWQ|gave up/);
    await store.pull(directory);
    expect(fs.readdirSync(directory).toSorted()).toStrictEqual(['run-1.json', 'run-2.json', 'run-3.json']);
  });

  it('should give the temporary clone of a named remote the authorization headers of the checkout for that remote', async () => {
    const checkout = userCheckout(sandbox, remoteUrl);
    vi.spyOn(process, 'cwd').mockReturnValue(checkout);
    const headers = recordCloneHeaders(sandbox);
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    await gitBranchHistoryStore({branch: 'performance-history'}).push({directory, written: ['run-1.json'], deleted: []});

    expect(fs.readFileSync(headers, 'utf8')).toBe(`http.file://${sandbox}/.extraheader AUTHORIZATION: basic cmVtb3RlLXRva2Vu\nhttp.extraheader AUTHORIZATION: basic dW5zY29wZWQ\n`);
  });

  it('should give the temporary clone of a remote URL only the authorization headers scoped to it', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(userCheckout(sandbox, remoteUrl));
    const headers = recordCloneHeaders(sandbox);
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json'], deleted: []});

    expect(fs.readFileSync(headers, 'utf8')).toBe(`http.file://${sandbox}/.extraheader AUTHORIZATION: basic cmVtb3RlLXRva2Vu\n`);
  });

  it('should give up after exactly 3 push attempts when another writer always pushes first', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{}', 'run-2.json': '{}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});
    const attempts = path.join(sandbox, 'attempts.log');
    installPreReceiveHook(sandbox, [
      `echo attempt >> '${attempts}'`,
      'export GIT_AUTHOR_NAME=Other GIT_AUTHOR_EMAIL=other@example.com GIT_COMMITTER_NAME=Other GIT_COMMITTER_EMAIL=other@example.com',
      'unset GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES',
      'commit=$(git commit-tree -p refs/heads/performance-history -m other "refs/heads/performance-history^{tree}")',
      'git update-ref refs/heads/performance-history "$commit"',
    ].join('\n'));

    const push = store.push({directory, written: ['run-2.json'], deleted: []});

    await expect(push).rejects.toThrow('gave up after 3 attempts');
    expect({attempts: fs.readFileSync(attempts, 'utf8'), files: remoteBranch(sandbox, 'performance-history').files})
      .toStrictEqual({attempts: 'attempt\nattempt\nattempt\n', files: ['performance-history/run-1.json']});
  });

  it('should reject a push the remote refuses by policy after one attempt, with every extraheader value masked', async () => {
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});
    const attempts = path.join(sandbox, 'attempts.log');
    installPreReceiveHook(sandbox, `echo attempt >> '${attempts}'\necho 'rejected by policy, http.extraheader=X-Api-Key: hook-secret' >&2\nexit 1`);

    const push = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json'], deleted: []});

    await expect(push).rejects.toThrow('rejected by policy, http.extraheader=***');
    await expect(push).rejects.not.toThrow(/hook-secret|gave up/);
    expect({attempts: fs.readFileSync(attempts, 'utf8'), branches: remoteBranchNames(sandbox)}).toStrictEqual({attempts: 'attempt\n', branches: ''});
  });

  it('should reject with the error of the rebase when aborting it fails too, and warn about the abort', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const directory = writeRecords(sandbox, {'run-1.json': '{"run":1}', 'run-2.json': '{"run":2}'});
    const store = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl});
    await store.push({directory, written: ['run-1.json'], deleted: []});
    raceWithOtherWriter(sandbox, remoteUrl, {'run-other.json': '{"run":"other"}'});
    installCloneHooks(sandbox, {'pre-rebase': 'echo refused by pre-rebase >&2\nexit 1'});

    const push = store.push({directory, written: ['run-2.json'], deleted: []});

    await expect(push).rejects.toThrow('gitBranchHistoryStore: git rebase failed: refused by pre-rebase');
    expect(warning.mock.calls.map(([message]) => message.startsWith('gitBranchHistoryStore: could not abort the rebase'))).toStrictEqual([true]);
  });

  it('should keep the git variables of the environment away from the temporary clone', async () => {
    const victim = path.join(sandbox, 'victim');
    gitOutput(['init', '--quiet', victim]);
    fs.writeFileSync(path.join(victim, 'file.txt'), 'victim');
    gitOutput(['add', '-A'], victim);
    gitOutput(['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com', 'commit', '--quiet', '-m', 'victim'], victim);
    const victimState = (): Record<string, string> => ({
      references: gitOutput(['for-each-ref'], victim),
      status: gitOutput(['status', '--porcelain'], victim),
      config: fs.readFileSync(path.join(victim, '.git', 'config'), 'utf8'),
    });
    const before = victimState();
    vi.stubEnv('GIT_DIR', path.join(victim, '.git'));
    vi.stubEnv('GIT_WORK_TREE', victim);
    vi.stubEnv('GIT_INDEX_FILE', path.join(victim, '.git', 'index'));
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json'], deleted: []});
    vi.unstubAllEnvs();

    expect({victim: victimState(), remote: remoteBranch(sandbox, 'performance-history')}).toStrictEqual({victim: before, remote: {files: ['performance-history/run-1.json'], commits: '1'}});
  });

  it('should skip a history folder of the branch that is a symbolic link on pull', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    seedLinkedHistory(sandbox, remoteUrl);
    const directory = path.join(sandbox, 'history');

    await gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).pull(directory);

    expect({history: fs.readdirSync(directory), warnings: warning.mock.calls.length}).toStrictEqual({history: [], warnings: 1});
  });

  it('should reject a push to a branch whose history folder is a symbolic link and leave its target untouched', async () => {
    const outside = seedLinkedHistory(sandbox, remoteUrl);
    const directory = writeRecords(sandbox, {'run-1.json': '{}'});

    const push = gitBranchHistoryStore({branch: 'performance-history', remote: remoteUrl}).push({directory, written: ['run-1.json'], deleted: ['secret.json']});

    await expect(push).rejects.toThrow('gitBranchHistoryStore: the history "performance-history" of the branch is not a folder');
    expect({outside: fs.readdirSync(outside), commits: remoteBranch(sandbox, 'performance-history').commits}).toStrictEqual({outside: ['secret.json'], commits: '1'});
  });
});
