/* eslint-disable @typescript-eslint/naming-convention -- the keys of `classes` are the names of classes */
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
  CDPSessionFixture,
  heapSnapshotJson,
  PageFixture,
} from '../../../fixtures';
import {
  runRetentionCheck,
} from './check.helpers';

const carts = (count: number) => [heapSnapshotJson(Array.from({length: count}, () => ({name: 'Cart'})))];

/**
 * Page whose JS context is replaced as soon as Chromium has taken the second snapshot
 */
function pageReplacedDuringSecondSnapshot(): PageFixture {
  const session = new CDPSessionFixture(carts(1), carts(1));
  const fixture = new PageFixture(session);
  fixture.marker.evaluate.mockImplementation(async script => {
    if (session.send.mock.calls.filter(([method]) => method === 'HeapProfiler.takeHeapSnapshot').length === 2) {
      throw new Error('JSHandle is disposed');
    }

    return script();
  });
  return fixture;
}

/**
 * Refuse to delete a file that exists; removing a leftover that is not there, as before each write, still works
 */
function refuseDeletion(): void {
  const {rmSync} = fs;
  vi.spyOn(fs, 'rmSync').mockImplementation((file, options) => {
    if (fs.existsSync(file)) {
      throw new Error('EACCES: permission denied');
    }

    rmSync(file, options);
  });
}

describe('Check helpers', () => {
  let directory: string;
  const outputPath = (name: string) => path.join(directory, name);

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heap-check-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(directory, {recursive: true, force: true});
  });

  it('should delete both snapshots when nothing piles up, and return no paths to them', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(10)));

    await expect(runRetentionCheck(page, {name: 'Open the cart', async flow() {}}, outputPath)).resolves.toStrictEqual({
      repetitions: 10,
      manifestPath: outputPath('open-the-cart-manifest.json'),
    });

    expect(fs.readdirSync(directory)).toStrictEqual(['open-the-cart-manifest.json']);
  });

  it('should keep both snapshots and return their paths with keepSnapshots', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(10)));

    await expect(runRetentionCheck(page, {name: 'Open the cart', async flow() {}, keepSnapshots: true}, outputPath)).resolves.toStrictEqual({
      repetitions: 10,
      manifestPath: outputPath('open-the-cart-manifest.json'),
      snapshotPaths: {
        before: outputPath('open-the-cart-before.heapsnapshot'),
        after: outputPath('open-the-cart-after.heapsnapshot'),
      },
    });

    expect(fs.readdirSync(directory).toSorted()).toStrictEqual([
      'open-the-cart-after.heapsnapshot',
      'open-the-cart-before.heapsnapshot',
      'open-the-cart-manifest.json',
    ]);
  });

  it('should fail when a snapshot cannot be deleted, as it holds the memory of the page', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(1)));
    refuseDeletion();

    await expect(runRetentionCheck(page, {name: 'cart', async flow() {}}, outputPath)).rejects
      .toStrictEqual(new Error(`could not delete heap snapshot ${outputPath('cart-before.heapsnapshot')}: EACCES: permission denied`));
  });

  it('should warm up once, then settle the page before each snapshot', async () => {
    const session = new CDPSessionFixture(carts(1), carts(1));
    const fixture = new PageFixture(session);
    const flow = vi.fn(async () => {});

    await runRetentionCheck(fixture.page, {name: 'cart', flow, repetitions: 2}, outputPath);

    const calls = [
      ...session.send.mock.calls.map(([method], index) => ({call: method, order: session.send.mock.invocationCallOrder[index]!})),
      ...Object.entries({
        flow, evaluate: fixture.evaluate, mark: fixture.evaluateHandle, checkMarker: fixture.marker.evaluate, dispose: fixture.marker.dispose, detach: session.detach,
      }).flatMap(([call, {mock}]) => mock.invocationCallOrder.map(order => ({call, order}))),
    ];
    expect(calls.toSorted((a, b) => a.order - b.order).map(({call}) => call)).toStrictEqual([
      'Browser.getVersion',
      'flow',
      'mark',
      'evaluate',
      'Runtime.discardConsoleEntries',
      'HeapProfiler.collectGarbage',
      'HeapProfiler.takeHeapSnapshot',
      'flow',
      'flow',
      'evaluate',
      'Runtime.discardConsoleEntries',
      'HeapProfiler.collectGarbage',
      'checkMarker',
      'HeapProfiler.takeHeapSnapshot',
      'checkMarker',
      'dispose',
      'detach',
    ]);
  });

  it('should store the name, the repetitions and the browser for the owner only, also in place of an earlier file', async () => {
    const manifestPath = outputPath('open-close-dialog-manifest.json');
    fs.writeFileSync(manifestPath, '{}', {mode: 0o644});
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(1)));

    await runRetentionCheck(page, {name: '../open/close <dialog>', async flow() {}, repetitions: 3}, outputPath);

    expect(JSON.parse(fs.readFileSync(manifestPath, 'utf8'))).toStrictEqual({
      name: '../open/close <dialog>', repetitions: 3, browserVersion: 'HeadlessChrome/145.0.7632.6',
    });
    expect(fs.statSync(manifestPath).mode.toString(8)).toBe('100600');
    expect(fs.readdirSync(directory)).toStrictEqual(['open-close-dialog-manifest.json']);
  });

  it.each([
    ['..', 'check'],
    ['/etc/Passwd', 'etc-passwd'],
    [String.raw`C:\Users`, 'c-users'],
    ['Menü öffnen!', 'menü-öffnen'],
  ])('should keep the files of the name %s in the output folder', async (name, slug) => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(1)));

    const {manifestPath} = await runRetentionCheck(page, {name, async flow() {}}, outputPath);

    expect(manifestPath).toBe(path.join(directory, `${slug}-manifest.json`));
  });

  it('should fail with the name as given, what piled up and both files', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(4)));

    await expect(runRetentionCheck(page, {name: 'open/close', async flow() {}, repetitions: 3}, outputPath)).rejects.toStrictEqual(new Error([
      'open/close retains objects:',
      'Cart: 4 retained, +3 over 3 repetitions (+1 per repetition)',
      `Snapshot before: ${outputPath('open-close-before.heapsnapshot')}`,
      `Snapshot after: ${outputPath('open-close-after.heapsnapshot')}`,
    ].join('\n')));
  });

  it('should keep both snapshots of a flow that retains objects', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(11)));

    await expect(runRetentionCheck(page, {name: 'cart', async flow() {}}, outputPath)).rejects.toThrow('cart retains objects');

    expect(fs.readdirSync(directory).toSorted()).toStrictEqual(['cart-after.heapsnapshot', 'cart-before.heapsnapshot', 'cart-manifest.json']);
  });

  it('should pass a class that grows by no more than allowed, and leave only the manifest', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(11)));

    await expect(runRetentionCheck(page, {name: 'cart', async flow() {}, allow: {classes: {Cart: 1}}}, outputPath)).resolves
      .toStrictEqual({repetitions: 10, manifestPath: outputPath('cart-manifest.json')});

    expect(fs.readdirSync(directory)).toStrictEqual(['cart-manifest.json']);
  });

  it('should fail a class that grows by more than allowed, and keep both snapshots', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(12)));

    await expect(runRetentionCheck(page, {name: 'cart', async flow() {}, allow: {classes: {Cart: 1}}}, outputPath)).rejects
      .toThrow('Cart: 12 retained, +11 over 10 repetitions (+1.1 per repetition, allowed 1)');

    expect(fs.readdirSync(directory).toSorted()).toStrictEqual(['cart-after.heapsnapshot', 'cart-before.heapsnapshot', 'cart-manifest.json']);
  });

  it('should keep the snapshot it had taken when the flow fails afterwards', async () => {
    const {page} = new PageFixture(new CDPSessionFixture(carts(1), carts(1)));
    const flow = vi.fn(async () => {}).mockResolvedValueOnce().mockRejectedValueOnce(new Error('flow failed'));

    await expect(runRetentionCheck(page, {name: 'cart', flow}, outputPath)).rejects.toThrow('flow failed');

    expect(fs.readdirSync(directory)).toStrictEqual(['cart-before.heapsnapshot']);
  });

  it.each([
    ['truncated', [heapSnapshotJson([{name: 'T0KEN'}]).slice(0, -5)]],
    ['garbage', ['T0KEN']],
    ['empty', []],
    ['without nodes', ['{"strings":["T0KEN"]}']],
  ])('should name the file of a snapshot that is %s', async (_, chunks) => {
    const message = (file: string) => `${outputPath(file)}: heap snapshot is missing, truncated or not parsable`;
    const options = {name: 'cart', async flow() {}};

    await expect(runRetentionCheck(new PageFixture(new CDPSessionFixture(chunks, carts(1))).page, options, outputPath)).rejects
      .toStrictEqual(new Error(message('cart-before.heapsnapshot')));
    await expect(runRetentionCheck(new PageFixture(new CDPSessionFixture(carts(1), chunks)).page, options, outputPath)).rejects
      .toStrictEqual(new Error(message('cart-after.heapsnapshot')));
  });

  it.each([
    ['no repetitions', {name: 'cart', repetitions: 0}, 'repetitions must be a positive integer, got 0'],
    ['half a repetition', {name: 'cart', repetitions: 1.5}, 'repetitions must be a positive integer, got 1.5'],
    ['repetitions that are no number', {name: 'cart', repetitions: Number.NaN}, 'repetitions must be a positive integer, got NaN'],
    ['an invalid allowance of a class', {name: 'cart', allow: {classes: {Cart: -1}}}, 'allow.classes["Cart"] must be a non-negative integer, got -1'],
    ['an invalid allowance of detached nodes', {name: 'cart', allow: {detachedNodes: 1.5}}, 'allow.detachedNodes must be a non-negative integer, got 1.5'],
    ['an empty name', {name: ''}, 'name must not be empty'],
    ['a blank name', {name: ' '}, 'name must not be empty'],
  ])('should reject %s before it touches the page', async (_, options, message) => {
    const fixture = new PageFixture(new CDPSessionFixture());
    const flow = vi.fn(async () => {});

    await expect(runRetentionCheck(fixture.page, {...options, flow}, outputPath)).rejects.toThrow(message);

    expect(flow).not.toHaveBeenCalled();
    expect(fixture.newCDPSession).not.toHaveBeenCalled();
  });

  it('should reject a page that is already closed', async () => {
    const fixture = new PageFixture(new CDPSessionFixture());
    fixture.isClosed.mockReturnValue(true);
    const flow = vi.fn(async () => {});

    await expect(runRetentionCheck(fixture.page, {name: 'cart', flow}, outputPath)).rejects.toThrow('page closed');

    expect(flow).not.toHaveBeenCalled();
    expect(fixture.newCDPSession).not.toHaveBeenCalled();
  });

  it('should reject a browser without CDP sessions before the flow runs', async () => {
    const fixture = new PageFixture(new CDPSessionFixture());
    fixture.newCDPSession.mockRejectedValue(new Error('CDP session is only available in Chromium'));
    const flow = vi.fn(async () => {});

    await expect(runRetentionCheck(fixture.page, {name: 'cart', flow}, outputPath)).rejects.toThrow('Chromium only');

    expect(flow).not.toHaveBeenCalled();
  });

  it('should reject a page that was reloaded or navigated, before the second snapshot', async () => {
    const session = new CDPSessionFixture(carts(1), carts(1));
    const fixture = new PageFixture(session);
    fixture.marker.evaluate.mockRejectedValue(new Error('JSHandle is disposed'));
    fixture.marker.dispose.mockRejectedValue(new Error('JSHandle is disposed'));

    await expect(runRetentionCheck(fixture.page, {name: 'cart', async flow() {}}, outputPath)).rejects
      .toThrow('page reloaded or navigated; JS context replaced');

    expect(fs.existsSync(outputPath('cart-after.heapsnapshot'))).toBe(false);
    expect(session.detach).toHaveBeenCalledOnce();
  });

  it('should reject a page that was reloaded or navigated while the second snapshot was taken', async () => {
    const {page} = pageReplacedDuringSecondSnapshot();

    await expect(runRetentionCheck(page, {name: 'cart', async flow() {}}, outputPath)).rejects
      .toThrow('page reloaded or navigated; JS context replaced');

    expect(fs.readdirSync(directory).toSorted()).toStrictEqual(['cart-after.heapsnapshot', 'cart-before.heapsnapshot']);
  });

  it('should say that the flow closed the page, whatever fails because of it', async () => {
    const session = new CDPSessionFixture(carts(1), carts(1));
    const fixture = new PageFixture(session);
    const closed = new Error('Target page, context or browser has been closed');
    fixture.marker.dispose.mockRejectedValue(closed);
    session.detach.mockRejectedValue(closed);
    const flow = vi.fn(async () => {}).mockResolvedValueOnce().mockImplementationOnce(async () => {
      fixture.isClosed.mockReturnValue(true);
      throw closed;
    });

    await expect(runRetentionCheck(fixture.page, {name: 'cart', flow}, outputPath)).rejects.toThrow('page closed');
  });

  it('should raise the error of the flow itself, also when the clean-up fails', async () => {
    const session = new CDPSessionFixture(carts(1), carts(1));
    const fixture = new PageFixture(session);
    fixture.marker.dispose.mockRejectedValue(new Error('dispose failed'));
    session.detach.mockRejectedValue(new Error('detach failed'));
    const failure = new Error('expect(locator).toBeVisible() failed');
    const flow = vi.fn(async () => {}).mockResolvedValueOnce().mockRejectedValueOnce(failure);

    await expect(runRetentionCheck(fixture.page, {name: 'cart', flow}, outputPath)).rejects.toBe(failure);

    expect(fixture.marker.dispose).toHaveBeenCalledOnce();
    expect(session.detach).toHaveBeenCalledOnce();
  });

  it('should pass although the clean-up fails', async () => {
    const session = new CDPSessionFixture(carts(1), carts(1));
    session.detach.mockRejectedValue(new Error('detach failed'));

    await expect(runRetentionCheck(new PageFixture(session).page, {name: 'cart', async flow() {}}, outputPath)).resolves
      .toMatchObject({repetitions: 10});
  });
});
