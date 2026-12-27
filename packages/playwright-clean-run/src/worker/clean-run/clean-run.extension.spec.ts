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
  Logger,
} from '@test-metrics/core';
import {
  consoleMessage,
  ContextFixture,
  PageFixture,
  requestOf,
} from '../../collectors/clean-run/clean-run.collector.fixture';
import {
  type CleanRunTestFixtures,
  type CleanRunTestOptions,
} from './clean-run.interfaces';
import {
  playwrightTest,
  TestInfoFixture,
} from './clean-run.extension.fixture';
import {
  test,
} from './clean-run.extension';

vi.mock('@playwright/test', () => ({test: playwrightTest}));

const updateHint = 'To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.';
const newEntry = ['The test passed, but its page produced new entries (1):', '  console-error  The cart is broken', updateHint].join('\n');
const acceptedBaseline = `{
  "version": 1,
  "entries": [
    {
      "kind": "console-error",
      "text": "The cart is broken"
    }
  ]
}
`;

const extraBaseline = `{
  "version": 1,
  "entries": [
    {
      "kind": "console-warning",
      "text": "careful"
    },
    {
      "kind": "unexpected-host",
      "text": "https://:id.ads.test"
    }
  ]
}
`;

describe('clean-run extension', () => {
  let rootDir: string;
  let context: ContextFixture;
  let info: TestInfoFixture;

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-run-extension-'));
    context = new ContextFixture();
    info = new TestInfoFixture(rootDir);
    vi.stubEnv('CI', '');
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(rootDir, {recursive: true, force: true});
  });

  /**
   * Body of a test whose page sends a request and logs the errors
   */
  const logErrors = (...errors: string[]) => async () => {
    context.emit('page', new PageFixture());
    context.emit('request', requestOf('https://app.test/cart'));
    for (const error of errors) {
      context.emit('console', consoleMessage(error));
    }
  };

  const runCheck = async (body: (watchContext: CleanRunTestFixtures['watchContext']) => Promise<void>, {
    cleanRun = {}, browserName = 'chromium', baseUrl,
  }: Partial<CleanRunTestOptions> & {browserName?: string; baseUrl?: string} = {}) => {
    const [watchContextFixture] = playwrightTest.watchContext;
    await watchContextFixture({
      cleanRun,
      browserName,
      // eslint-disable-next-line @typescript-eslint/naming-convention -- name of the option of Playwright
      baseURL: baseUrl,
      context: context.context,
    }, body, info.testInfo);
  };

  /**
   * Text of every file below the root folder
   */
  const writtenFiles = () => fs.readdirSync(rootDir, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile())
    .map(entry => fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));

  /**
   * Replace every written baseline by one without entries, which is malformed
   */
  const breakBaselines = () => {
    for (const file of fs.readdirSync(rootDir, {recursive: true, encoding: 'utf8'}).filter(name => name.endsWith('.json'))) {
      fs.writeFileSync(path.join(rootDir, file), '{}');
    }
  };

  const acceptErrors = async (...errors: string[]) => {
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    await runCheck(logErrors(...errors));
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '');
    context = new ContextFixture();
  };

  it('should extend the test of Playwright with a check of every test that is on by default', () => {
    expect(test).toBe(playwrightTest);
    expect({option: playwrightTest.option, settings: playwrightTest.watchContext[1]}).toStrictEqual({option: [{}, {option: true}], settings: {auto: true}});
  });

  it('should fail a passed test with a new entry and name it', async () => {
    await expect(runCheck(logErrors('The cart is broken'))).rejects.toThrow(new Error(newEntry));
    expect(writtenFiles()).toStrictEqual([]);
  });

  it('should pass a test without entries', async () => {
    await expect(runCheck(logErrors())).resolves.toBeUndefined();
  });

  it('should write the baseline with an update, and pass its entries from then on', async () => {
    await acceptErrors('The cart is broken');

    expect(writtenFiles()).toStrictEqual([acceptedBaseline]);
    await expect(runCheck(logErrors('The cart is broken'))).resolves.toBeUndefined();
  });

  it('should only name the entries that are not in the baseline', async () => {
    await acceptErrors('The menu is broken');

    await expect(runCheck(logErrors('The menu is broken', 'The cart is broken'))).rejects.toThrow(new Error(newEntry));
  });

  it('should refuse an update in CI and write nothing', async () => {
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    vi.stubEnv('CI', 'true');

    await expect(runCheck(logErrors('The cart is broken'))).rejects.toThrow('UPDATE_CLEAN_RUN_BASELINE=1 is refused, as CI is set.');
    expect(writtenFiles()).toStrictEqual([]);
  });

  it('should run the test, but neither observe nor judge it with cleanRun: false', async () => {
    const observe = vi.spyOn(context, 'on');
    const body = vi.fn(logErrors('The cart is broken'));

    await expect(runCheck(body, {cleanRun: false, browserName: 'firefox'})).resolves.toBeUndefined();
    expect({runs: body.mock.calls.length, listeners: observe.mock.calls}).toStrictEqual({runs: 1, listeners: []});
  });

  it.each([
    {status: 'failed', expectedStatus: 'passed'},
    {status: 'timedOut', expectedStatus: 'passed'},
    {status: 'failed', expectedStatus: 'failed'},
  ])('should add no error and accept nothing when a test is $status and expected to be $expectedStatus', async ({status, expectedStatus}) => {
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    Object.assign(info, {status, expectedStatus});

    await expect(runCheck(logErrors('The cart is broken'))).resolves.toBeUndefined();
    expect(writtenFiles()).toStrictEqual([]);
  });

  it('should fail a passed test that loaded no page, also with an update', async () => {
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');

    await expect(runCheck(async () => {})).rejects.toThrow('playwright-clean-run observed 0 page(s) and 0 request(s) in the context of this test.');
  });

  it('should fail a passed test in another browser', async () => {
    await expect(runCheck(logErrors(), {browserName: 'firefox'})).rejects.toThrow('playwright-clean-run supports Chromium only, not firefox.');
  });

  it('should log and annotate how many entries are ignored, without naming them', async () => {
    const log = vi.spyOn(Logger, 'info').mockImplementation(() => {});

    await runCheck(logErrors('ResizeObserver loop', 'Ads are blocked', 'Ads are blocked'), {cleanRun: {ignore: {message: ['ResizeObserver', 'Ads']}}});

    expect({logs: log.mock.calls, annotations: info.annotations}).toStrictEqual({
      logs: [['2 entries ignored']],
      annotations: [{type: 'clean-run-ignored', description: '2 entries ignored'}],
    });
  });

  it('should not report ignored entries of a failed test or when there are none', async () => {
    const log = vi.spyOn(Logger, 'info').mockImplementation(() => {});

    await runCheck(logErrors());
    info.status = 'failed';
    await runCheck(logErrors('Ads are blocked'), {cleanRun: {ignore: {message: ['Ads']}}});

    expect({logs: log.mock.calls, annotations: info.annotations}).toStrictEqual({logs: [], annotations: []});
  });

  it('should reject a pattern that ignores everything before the test runs', async () => {
    const body = vi.fn(logErrors());

    await expect(runCheck(body, {cleanRun: {ignore: {message: ['']}}})).rejects.toThrow('matches every message');
    expect(body).not.toHaveBeenCalled();
  });

  it('should fail on a new console warning only if extraKinds enables it', async () => {
    const logWarning = async () => {
      await logErrors()();
      context.emit('console', consoleMessage('careful', {type: 'warning'}));
    };

    await expect(runCheck(logWarning)).resolves.toBeUndefined();
    context = new ContextFixture();
    await expect(runCheck(logWarning, {cleanRun: {extraKinds: ['console-warning']}})).rejects.toThrow('new entries (1):\n  console-warning  careful\n');
  });

  it('should accept both extra kinds in the baseline, which then passes with and without them', async () => {
    const extra = {cleanRun: {extraKinds: ['unexpected-host', 'console-warning']}, baseUrl: 'https://base.test/'} satisfies Parameters<typeof runCheck>[1];
    const body = async () => {
      await logErrors()();
      context.emit('request', requestOf('https://base.test/api'));
      context.emit('request', requestOf('https://3f2a1b9c4d.ads.test/pixel?code=seededToken'));
      context.emit('console', consoleMessage('careful', {type: 'warning'}));
    };

    await expect(runCheck(body, extra)).rejects.toThrow(new Error([
      'The test passed, but its page produced new entries (2):',
      '  console-warning  careful',
      '  unexpected-host  https://:id.ads.test',
      updateHint,
    ].join('\n')));

    context = new ContextFixture();
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    await runCheck(body, extra);
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '');

    expect(writtenFiles()).toStrictEqual([extraBaseline]);

    context = new ContextFixture();
    await expect(runCheck(body, extra)).resolves.toBeUndefined();
    context = new ContextFixture();
    await expect(runCheck(body)).resolves.toBeUndefined();
  });

  it('should reject an unknown extra kind before the test runs', async () => {
    const body = vi.fn(logErrors());

    // @ts-expect-error -- a config in JavaScript can hold a misspelled kind
    await expect(runCheck(body, {cleanRun: {extraKinds: ['console-warnings']}}))
      .rejects.toThrow(new TypeError('The value \'console-warnings\' in `extraKinds` of `cleanRun` is not one of \'console-warning\', \'unexpected-host\''));
    expect(body).not.toHaveBeenCalled();
  });

  /**
   * Body of a test that only uses a context of its own, whose page sends a request and logs the errors
   */
  const logErrorsElsewhere = (...errors: string[]) => async (watchContext: CleanRunTestFixtures['watchContext']) => {
    const other = new ContextFixture();
    watchContext(other.context);
    other.emit('page', new PageFixture());
    other.emit('request', requestOf('https://app.test/cart'));
    for (const error of errors) {
      other.emit('console', consoleMessage(error));
    }
  };

  it('should judge a further context like the one of the test and accept its entries in the same baseline', async () => {
    const body = async (watchContext: CleanRunTestFixtures['watchContext']) => {
      await logErrors()();
      await logErrorsElsewhere('The cart is broken')(watchContext);
    };

    await expect(runCheck(body)).rejects.toThrow(new Error(newEntry));

    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    await runCheck(body);
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '');

    expect(writtenFiles()).toStrictEqual([acceptedBaseline]);
    await expect(runCheck(body)).resolves.toBeUndefined();
  });

  it('should pass a test that only uses a context of its own', async () => {
    await expect(runCheck(logErrorsElsewhere())).resolves.toBeUndefined();
  });

  it('should accept any context and listen to none with cleanRun: false', async () => {
    const navigated = new ContextFixture();
    navigated.openPages = [new PageFixture()];

    await expect(runCheck(async watchContext => {
      watchContext(navigated.context);
    }, {cleanRun: false})).resolves.toBeUndefined();
    expect([...context.eventNames(), ...navigated.eventNames()]).toStrictEqual([]);
  });

  const observing = {cleanRun: {observe: true}} satisfies Parameters<typeof runCheck>[1];
  const observedEntry = 'New entries observed (1), not failing the test:\n  console-error  The cart is broken';

  it('should log and annotate a new entry once with observe, and pass without a baseline', async () => {
    const log = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    await expect(runCheck(logErrors('The cart is broken', 'The cart is broken'), observing)).resolves.toBeUndefined();
    expect({logs: log.mock.calls, annotations: info.annotations, files: writtenFiles()}).toStrictEqual({
      logs: [[observedEntry]],
      annotations: [{type: 'clean-run-observed', description: observedEntry}],
      files: [],
    });
  });

  it.each(['', 'true'])('should write no baseline with observe, an update and CI=%j, and not refuse the update', async ci => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');
    vi.stubEnv('CI', ci);

    await expect(runCheck(logErrors('The cart is broken'), observing)).resolves.toBeUndefined();
    expect({annotations: info.annotations.length, files: writtenFiles()}).toStrictEqual({annotations: 1, files: []});
  });

  it('should only report what the baseline does not accept with observe, and neither change nor delete the baseline', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    await acceptErrors('The menu is broken');
    const accepted = writtenFiles();
    vi.stubEnv('UPDATE_CLEAN_RUN_BASELINE', '1');

    await runCheck(logErrors(), observing);
    context = new ContextFixture();
    await runCheck(logErrors('The menu is broken', 'The cart is broken'), observing);

    expect({annotations: info.annotations, files: writtenFiles()}).toStrictEqual({
      annotations: [{type: 'clean-run-observed', description: observedEntry}],
      files: accepted,
    });
  });

  it('should observe a further context like the one of the test', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    await expect(runCheck(logErrorsElsewhere('The cart is broken'), observing)).resolves.toBeUndefined();
    expect(info.annotations).toStrictEqual([{type: 'clean-run-observed', description: observedEntry}]);
  });

  it('should report nothing with observe for a test that failed on its own', async () => {
    const log = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    info.status = 'failed';

    await expect(runCheck(logErrors('The cart is broken'), observing)).resolves.toBeUndefined();
    expect({logs: log.mock.calls, annotations: info.annotations}).toStrictEqual({logs: [], annotations: []});
  });

  it('should still fail with observe if nothing was observed or the browser is another one', async () => {
    await expect(runCheck(async () => {}, observing)).rejects.toThrow('playwright-clean-run observed 0 page(s) and 0 request(s) in the context of this test.');
    await expect(runCheck(logErrors(), {...observing, browserName: 'firefox'})).rejects.toThrow('playwright-clean-run supports Chromium only, not firefox.');
  });

  it('should still fail with observe if the baseline is malformed', async () => {
    await acceptErrors('The cart is broken');
    breakBaselines();

    await expect(runCheck(logErrors(), observing)).rejects.toThrow('playwright-clean-run could not read the baseline');
  });

  it('should reject an observe that is not a boolean before the test runs', async () => {
    const body = vi.fn(logErrors());

    // @ts-expect-error -- a config in JavaScript can hold a text
    await expect(runCheck(body, {cleanRun: {observe: 'true'}})).rejects.toThrow(new TypeError('The value \'true\' of `observe` in `cleanRun` is not a boolean'));
    expect(body).not.toHaveBeenCalled();
  });

  /**
   * Run a test on both contexts and tell how it ended and what still listens to them
   */
  const listenersAfter = async (body: () => Promise<void> = async () => {}) => {
    const page = new PageFixture('about:blank');
    const other = new ContextFixture();
    other.openPages = [page];
    const [result] = await Promise.allSettled([runCheck(async watchContext => {
      watchContext(other.context);
      other.emit('request', requestOf('https://app.test/cart'));
      await body();
    })]);
    return {status: result.status, listeners: [context, other, page].flatMap(emitter => emitter.eventNames())};
  };

  it('should leave no listener behind, however the test ends', async () => {
    const passed = await listenersAfter();
    const withNewEntry = await listenersAfter(logErrors('The cart is broken'));
    const rejected = await listenersAfter(async () => {
      throw new Error('the assertion of the test');
    });
    info.status = 'failed';
    const failed = await listenersAfter();

    expect({
      passed, withNewEntry, rejected, failed,
    }).toStrictEqual({
      passed: {status: 'fulfilled', listeners: []},
      withNewEntry: {status: 'rejected', listeners: []},
      rejected: {status: 'rejected', listeners: []},
      failed: {status: 'fulfilled', listeners: []},
    });
  });

  it('should leave no listener behind when the baseline is malformed', async () => {
    await acceptErrors('The cart is broken');
    breakBaselines();

    expect(writtenFiles()).toStrictEqual(['{}']);
    expect(await listenersAfter()).toStrictEqual({status: 'rejected', listeners: []});
  });

  it('should refuse a context once the test was judged', async () => {
    let leaked: CleanRunTestFixtures['watchContext'] = () => {};
    await runCheck(async watchContext => {
      leaked = watchContext;
      await logErrors()();
    });

    expect(() => {
      leaked(context.context);
    }).toThrow('watchContext() of playwright-clean-run was called after the test was judged.');
  });
});
