import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  nativeChromiumObservers,
} from '..';
import {
  CoverageObserver,
} from './coverage.observer';

const appScript = {
  scriptId: '1',
  url: 'https://coverage.example/app.js',
  functions: [
    {ranges: [{startOffset: 0, endOffset: 100, count: 1}]},
    {ranges: [{startOffset: 50, endOffset: 80, count: 0}]},
  ],
};

const missingScriptId = '5';

const scriptLength = 100;

/**
 * The error a promise rejects with, or undefined if it resolves, so a spec can compare the whole error with its cause
 *
 * @param promise promise of the command under test
 */
const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }

  return undefined;
};

/**
 * Stands in for Debugger.getScriptSource: the missing script is gone, as if the page had dropped it, every other one
 * has the script length
 *
 * @param request parameters of the command
 * @param request.scriptId id of the script in V8
 */
const sourceOrMissing = async ({scriptId}: {scriptId: string}): Promise<{scriptSource: string}> => {
  if (scriptId === missingScriptId) {
    throw new Error(`No script for id: ${missingScriptId}`);
  }

  return {scriptSource: 'x'.repeat(scriptLength)};
};

const pageStyleSheet = {header: {styleSheetId: 's', origin: 'regular'}};

/**
 * Lets a spec announce and remove stylesheets on the fixture, as Chromium does while the page loads and navigates
 */
const styleSheetEvents = (cdp: ChromiumCDPFixture) => {
  const added: Array<(event: unknown) => void> = [];
  const removed: Array<(event: unknown) => void> = [];
  cdp.CSS.styleSheetAdded.mockImplementation((listener: (event: unknown) => void) => {
    added.push(listener);
    return () => {};
  });
  cdp.CSS.styleSheetRemoved.mockImplementation((listener: (event: unknown) => void) => {
    removed.push(listener);
    return () => {};
  });
  return {
    add(event: unknown) {
      for (const listener of added) {
        listener(event);
      }
    },
    remove(event: unknown) {
      for (const listener of removed) {
        listener(event);
      }
    },
  };
};

const coveredPage = () => {
  const cdp = new ChromiumCDPFixture();
  const events = styleSheetEvents(cdp);
  cdp.CSS.startRuleUsageTracking.mockImplementation(async () => {
    events.add(pageStyleSheet);
    return {};
  });
  cdp.CSS.getStyleSheetText.mockResolvedValue({text: 'x'.repeat(40)});
  cdp.Profiler.takePreciseCoverage.mockResolvedValue({result: [appScript]});
  cdp.Debugger.getScriptSource.mockResolvedValue({scriptSource: 'x'.repeat(100)});
  cdp.CSS.stopRuleUsageTracking.mockResolvedValue({
    ruleUsage: [
      {
        styleSheetId: 's', startOffset: 0, endOffset: 10, used: true,
      },
      {
        styleSheetId: 's', startOffset: 10, endOffset: 40, used: false,
      },
    ],
  });
  return cdp;
};

describe('CoverageObserver', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should write the used and unused characters of JS and CSS', async () => {
    const cdp = coveredPage();
    const observer = new nativeChromiumObservers.coverage();
    const accumulator = {};

    await observer.onStart({}, cdp.client);
    await observer.onSampling({}, cdp.client);
    await observer.onStop(accumulator, cdp.client);

    expect(accumulator).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 70,
      jsUnusedBytes: 30,
      jsUnusedPercent: 30,
      cssTotalBytes: 40,
      cssUsedBytes: 10,
      cssUnusedBytes: 30,
      cssUnusedPercent: 75,
    });
  });

  it('should start in the order the domains need and never disable the profiler', async () => {
    const cdp = coveredPage();
    const observer = new nativeChromiumObservers.coverage();

    await observer.onStart({}, cdp.client);
    await observer.onStop({}, cdp.client);

    const order = [
      cdp.Debugger.enable,
      cdp.Profiler.startPreciseCoverage,
      cdp.CSS.styleSheetAdded,
      cdp.CSS.styleSheetRemoved,
      cdp.CSS.startRuleUsageTracking,
      cdp.Profiler.takePreciseCoverage,
      cdp.Profiler.stopPreciseCoverage,
      cdp.CSS.stopRuleUsageTracking,
      cdp.CSS.getStyleSheetText,
    ].flatMap(command => command.mock.invocationCallOrder);

    expect({
      calls: order.length,
      sorted: order.toSorted((left, right) => left - right),
      coverageStart: cdp.Profiler.startPreciseCoverage.mock.calls,
      disable: cdp.Profiler.disable.mock.calls.length,
    }).toStrictEqual({
      calls: 9,
      sorted: order,
      coverageStart: [[{callCount: false, detailed: false}]],
      disable: 0,
    });
  });

  it('should forward detailed and leave out the side that is turned off', async () => {
    const cdp = coveredPage();
    const observer = new nativeChromiumObservers.coverage({detailed: true, css: false});
    const accumulator = {};

    await observer.onStart({}, cdp.client);
    await observer.onStop(accumulator, cdp.client);

    expect({
      plugins: observer.plugins,
      coverageStart: cdp.Profiler.startPreciseCoverage.mock.calls,
      cssCalls: cdp.CSS.startRuleUsageTracking.mock.calls.length + cdp.CSS.stopRuleUsageTracking.mock.calls.length,
      accumulator,
    }).toStrictEqual({
      plugins: [nativeChromiumPlugins.profilerDomainPlugin],
      coverageStart: [[{callCount: false, detailed: true}]],
      cssCalls: 0,
      accumulator: {
        jsTotalBytes: 100, jsUsedBytes: 70, jsUnusedBytes: 30, jsUnusedPercent: 30,
      },
    });
  });

  it('should only track CSS without js and use the CSS domain plugin only', async () => {
    const cdp = coveredPage();
    const observer = new nativeChromiumObservers.coverage({js: false});
    const accumulator = {};

    await observer.onStart({}, cdp.client);
    await observer.onStop(accumulator, cdp.client);

    expect({
      plugins: observer.plugins,
      profilerCalls: cdp.Debugger.enable.mock.calls.length + cdp.Profiler.startPreciseCoverage.mock.calls.length + cdp.Profiler.takePreciseCoverage.mock.calls.length,
      accumulator,
    }).toStrictEqual({
      plugins: [nativeChromiumPlugins.cssDomainPlugin],
      profilerCalls: 0,
      accumulator: {
        cssTotalBytes: 40, cssUsedBytes: 10, cssUnusedBytes: 30, cssUnusedPercent: 75,
      },
    });
  });

  it('should keep the stylesheets of the page across steps, without injected and removed ones', async () => {
    const cdp = new ChromiumCDPFixture();
    const events = styleSheetEvents(cdp);
    cdp.CSS.getStyleSheetText.mockResolvedValue({text: 'x'.repeat(79)});
    const observer = new nativeChromiumObservers.coverage({js: false});
    const firstStep = {};
    const secondStep = {};

    await observer.onStart({}, cdp.client);
    events.add(pageStyleSheet);
    events.add({header: {styleSheetId: 'r', origin: 'regular'}});
    events.add({header: {styleSheetId: 'i', origin: 'injected'}});
    events.add({header: null});
    await observer.onStop(firstStep, cdp.client);
    events.remove({styleSheetId: 'r'});
    events.remove({});
    await observer.onStart({}, cdp.client);
    await observer.onStop(secondStep, cdp.client);

    expect({
      subscriptions: cdp.CSS.styleSheetAdded.mock.calls.length + cdp.CSS.styleSheetRemoved.mock.calls.length,
      texts: cdp.CSS.getStyleSheetText.mock.calls,
      firstStep,
      secondStep,
    }).toStrictEqual({
      subscriptions: 2,
      texts: [[{styleSheetId: 's'}], [{styleSheetId: 'r'}], [{styleSheetId: 's'}]],
      firstStep: {
        cssTotalBytes: 158, cssUsedBytes: 0, cssUnusedBytes: 158, cssUnusedPercent: 100,
      },
      secondStep: {
        cssTotalBytes: 79, cssUsedBytes: 0, cssUnusedBytes: 79, cssUnusedPercent: 100,
      },
    });
  });

  it('should leave out a stylesheet whose text cannot be read', async () => {
    const cdp = coveredPage();
    cdp.CSS.getStyleSheetText.mockRejectedValueOnce(new Error('No style sheet with given id found'));
    const observer = new nativeChromiumObservers.coverage({js: false});
    const accumulator = {};

    await observer.onStart({}, cdp.client);
    await observer.onStop(accumulator, cdp.client);

    expect(accumulator).toStrictEqual({
      cssTotalBytes: 0, cssUsedBytes: 0, cssUnusedBytes: 0, cssUnusedPercent: 0,
    });
  });

  it('should count no CSS on a page it never started on', async () => {
    const accumulator = {};

    await new nativeChromiumObservers.coverage({js: false}).onStop(accumulator, new ChromiumCDPFixture().client);

    expect(accumulator).toStrictEqual({
      cssTotalBytes: 0, cssUsedBytes: 0, cssUnusedBytes: 0, cssUnusedPercent: 0,
    });
  });

  it('should reject a second start while the first one runs', async () => {
    const cdp = coveredPage();
    const observer = new nativeChromiumObservers.coverage();

    const first = observer.onStart({}, cdp.client);

    await expect(observer.onStart({}, cdp.client)).rejects.toThrow('CoverageObserver.onStart command failed: Start already running');
    await first;
  });

  it('should wrap a failing start with its cause and release the lock', async () => {
    const cdp = coveredPage();
    const cause = new Error('Profiler is busy');
    cdp.Profiler.startPreciseCoverage.mockRejectedValueOnce(cause);
    const observer = new nativeChromiumObservers.coverage();

    const error = await rejectionOf(observer.onStart({}, cdp.client));

    expect(error).toStrictEqual(new Error('CoverageObserver.onStart command failed: Error: Profiler is busy', {cause}));
    await expect(observer.onStart({}, cdp.client)).resolves.toBeUndefined();
  });

  it('should stop precise coverage and the CSS rule usage tracking when the start fails, logging a failed stop', async () => {
    const cdp = coveredPage();
    const cause = new Error('CSS agent is not enabled');
    cdp.CSS.startRuleUsageTracking.mockRejectedValueOnce(cause);
    cdp.CSS.stopRuleUsageTracking.mockRejectedValueOnce(new Error('Rule usage tracking is not started'));
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    const error = await rejectionOf(new nativeChromiumObservers.coverage().onStart({}, cdp.client));

    expect({
      error,
      preciseCoverageStops: cdp.Profiler.stopPreciseCoverage.mock.calls.length,
      ruleUsageStops: cdp.CSS.stopRuleUsageTracking.mock.calls.length,
      warnings: warning.mock.calls,
    }).toStrictEqual({
      error: new Error('CoverageObserver.onStart command failed: Error: CSS agent is not enabled', {cause}),
      preciseCoverageStops: 1,
      ruleUsageStops: 1,
      warnings: [['CoverageObserver could not stop the CSS rule usage tracking after a failure', 'Error: Rule usage tracking is not started']],
    });
  });

  it('should report the failure of taking the coverage when stopping precise coverage fails too', async () => {
    const cdp = coveredPage();
    const cause = new Error('Target closed');
    cdp.Profiler.takePreciseCoverage.mockRejectedValueOnce(cause);
    cdp.Profiler.stopPreciseCoverage.mockRejectedValueOnce(new Error('Precise coverage has not been started'));
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    const error = await rejectionOf(new nativeChromiumObservers.coverage({css: false}).onStop({}, cdp.client));

    expect({error, warnings: warning.mock.calls}).toStrictEqual({
      error: new Error('CoverageObserver.onStop command failed: Error: Target closed', {cause}),
      warnings: [['CoverageObserver could not stop the precise coverage after a failure', 'Error: Precise coverage has not been started']],
    });
  });

  it('should stop precise coverage when taking it fails and wrap the error with its cause', async () => {
    const cdp = coveredPage();
    const cause = new Error('Target closed');
    cdp.Profiler.takePreciseCoverage.mockRejectedValueOnce(cause);
    const accumulator = {};

    const error = await rejectionOf(new nativeChromiumObservers.coverage().onStop(accumulator, cdp.client));

    expect({
      error,
      stopCalls: cdp.Profiler.stopPreciseCoverage.mock.calls.length,
      accumulator,
    }).toStrictEqual({
      error: new Error('CoverageObserver.onStop command failed: Error: Target closed', {cause}),
      stopCalls: 1,
      accumulator: {},
    });
  });

  it('should stop the CSS rule usage tracking when taking the JS coverage fails and rethrow the first error', async () => {
    const cdp = coveredPage();
    const cause = new Error('Target closed');
    cdp.Profiler.takePreciseCoverage.mockRejectedValueOnce(cause);
    cdp.CSS.stopRuleUsageTracking.mockRejectedValueOnce(new Error('CSS agent is not enabled'));
    const observer = new nativeChromiumObservers.coverage();
    const accumulator = {};

    await observer.onStart({}, cdp.client);
    const error = await rejectionOf(observer.onStop(accumulator, cdp.client));

    expect({
      error,
      cssStopCalls: cdp.CSS.stopRuleUsageTracking.mock.calls.length,
      accumulator,
    }).toStrictEqual({
      error: new Error('CoverageObserver.onStop command failed: Error: Target closed', {cause}),
      cssStopCalls: 1,
      accumulator: {},
    });
  });

  it('should stop the CSS rule usage tracking when a script source has an unexpected payload', async () => {
    const cdp = coveredPage();
    cdp.Debugger.getScriptSource.mockResolvedValueOnce({scriptSource: 1});
    const accumulator = {};

    await expect(new nativeChromiumObservers.coverage().onStop(accumulator, cdp.client))
      .rejects.toThrow('CoverageObserver.onStop command failed: Error: Debugger.getScriptSource returned an unexpected payload for script 1');
    expect({
      cssStopCalls: cdp.CSS.stopRuleUsageTracking.mock.calls.length,
      accumulator,
    }).toStrictEqual({cssStopCalls: 1, accumulator: {}});
  });

  it('should reject a malformed rule usage payload without writing any key', async () => {
    const cdp = coveredPage();
    cdp.CSS.stopRuleUsageTracking.mockResolvedValueOnce({ruleUsage: [{startOffset: 0, endOffset: Number.NaN, used: true}]});
    const accumulator = {};

    await expect(new nativeChromiumObservers.coverage().onStop(accumulator, cdp.client))
      .rejects.toThrow('CoverageObserver.onStop command failed: Error: CSS.stopRuleUsageTracking returned an unexpected payload');
    expect(accumulator).toStrictEqual({});
  });

  it('should reject a malformed precise coverage payload without writing any key', async () => {
    const cdp = coveredPage();
    cdp.Profiler.takePreciseCoverage.mockResolvedValueOnce({result: [{scriptId: 1}]});
    const accumulator = {};

    await expect(new nativeChromiumObservers.coverage().onStop(accumulator, cdp.client))
      .rejects.toThrow('CoverageObserver.onStop command failed: Error: Profiler.takePreciseCoverage returned an unexpected payload');
    expect(accumulator).toStrictEqual({});
  });

  it('should not read the source of skipped scripts and leave out scripts whose source fails', async () => {
    const cdp = coveredPage();
    cdp.Profiler.takePreciseCoverage.mockResolvedValueOnce({
      result: [
        appScript,
        {...appScript, scriptId: '2', url: 'chrome-extension://abc/content.js'},
        {...appScript, scriptId: '3', url: 'about:blank'},
        {...appScript, scriptId: '4', url: ''},
        {...appScript, scriptId: missingScriptId, url: 'https://coverage.example/gone.js'},
      ],
    });
    cdp.Debugger.getScriptSource.mockImplementation(sourceOrMissing);
    const accumulator = {};

    await new nativeChromiumObservers.coverage({css: false}).onStop(accumulator, cdp.client);

    expect({
      sources: cdp.Debugger.getScriptSource.mock.calls,
      accumulator,
    }).toStrictEqual({
      sources: [[{scriptId: '1'}], [{scriptId: '4'}], [{scriptId: missingScriptId}]],
      accumulator: {
        jsTotalBytes: 200, jsUsedBytes: 140, jsUnusedBytes: 60, jsUnusedPercent: 30,
      },
    });
  });

  it('should be registered as coverage with both domain plugins by default', () => {
    const observer = new nativeChromiumObservers.coverage();

    expect({
      registered: nativeChromiumObservers.coverage,
      name: observer.name,
      plugins: observer.plugins,
      options: observer['options'],
    }).toStrictEqual({
      registered: CoverageObserver,
      name: 'coverage',
      plugins: [nativeChromiumPlugins.profilerDomainPlugin, nativeChromiumPlugins.cssDomainPlugin],
      options: {
        triggerGarbageCollectionOnObserve: false, js: true, css: true, detailed: false,
      },
    });
  });
});
