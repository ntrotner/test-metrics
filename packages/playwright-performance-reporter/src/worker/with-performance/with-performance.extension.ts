import type {
  TestType,
} from '@playwright/test';
import {
  type Options,
} from '@test-metrics/metrics-engine';
import {
  measurementsAttachmentName,
} from '../../types/attachments.consts';
import {
  PerformanceCollector,
} from '../../collectors/performance/performance.collector';
import {
  isExtensionOf,
} from './with-performance.guards';
import {
  type BaseTestArgs,
  type BaseTestType,
  type BaseWorkerArgs,
  type CaptureState,
  type PerformanceTestArgs,
} from './with-performance.interfaces';

/**
 * Collector of the test that currently runs in this worker. A worker runs one test at a time.
 */
let activeCollector: PerformanceCollector | undefined;

/**
 * Measure every test inside its worker on Playwright's CDP session, for the reporter option `mode: 'fixture'`.
 * Works with any amount of workers and with sharding, as no debugging port is needed.
 * `test.step()` of the returned test type measures the step, so apply it after all other `extend` calls.
 * Its tests get the fixture `captureState`, see {@link CaptureState}.
 *
 * @example
 * import {test as base} from '@playwright/test';
 * import {withPerformance} from 'playwright-performance-reporter/worker';
 * import {performanceOptions} from './performance-options';
 *
 * export const test = withPerformance(base, performanceOptions);
 *
 * @param base test type to extend
 * @param options same options as passed to the reporter
 */
export function withPerformance<TestArgs extends BaseTestArgs, WorkerArgs extends BaseWorkerArgs>(
  base: TestType<TestArgs, WorkerArgs>,
  options: Options,
): TestType<TestArgs & PerformanceTestArgs, WorkerArgs> {
  const baseTest: BaseTestType = base;
  const test = baseTest.extend<{performanceCollector: PerformanceCollector | undefined; captureState: CaptureState}>({
    // The requests of the API request context are recorded for `requestTiming`
    async request({request, performanceCollector}, use) {
      await use(performanceCollector ? performanceCollector.wrapApiRequest(request) : request);
    },
    performanceCollector: [async ({context, browserName}, use, testInfo) => {
      if (browserName !== 'chromium') {
        // CDP sessions are only available in Chromium
        await use(undefined);
        return;
      }

      const collector = new PerformanceCollector(options, testInfo);
      collector.observeContext(context);
      activeCollector = collector;
      try {
        await collector.testBegin();
        await use(collector);
      } finally {
        activeCollector = undefined;
        const chunks = await collector.testEnd();
        await testInfo.attach(measurementsAttachmentName, {body: JSON.stringify(chunks), contentType: 'application/json'});
      }
    }, {auto: true}],
    async captureState({performanceCollector}, use) {
      let collector = performanceCollector;
      await use(async name => collector?.mark(name));
      // A call kept past the test must not measure into its ended collector
      collector = undefined;
    },
  });

  const originalStep = test.step;
  const step: typeof test.step = async (title, body, stepOptions) => originalStep(title, async stepInfo => {
    const collector = activeCollector;
    if (!collector) {
      return body(stepInfo);
    }

    await collector.stepBegin(title);
    try {
      return await body(stepInfo);
    } finally {
      await collector.stepEnd();
    }
  }, stepOptions);
  step.skip = originalStep.skip.bind(originalStep);
  test.step = step;

  if (!isExtensionOf(test, base)) {
    throw new TypeError('The extended test type lost the fixtures of its base');
  }

  return test;
}
