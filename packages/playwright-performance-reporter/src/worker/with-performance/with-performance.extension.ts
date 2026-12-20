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
  type BaseTestType,
} from './with-performance.interfaces';

/**
 * Collector of the test that currently runs in this worker. A worker runs one test at a time.
 */
let activeCollector: PerformanceCollector | undefined;

/**
 * Measure every test inside its worker on Playwright's CDP session, for the reporter option `mode: 'fixture'`.
 * Works with any amount of workers and with sharding, as no debugging port is needed.
 * `test.step()` of the returned test type measures the step, so apply it after all other `extend` calls.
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
export function withPerformance<T extends BaseTestType>(base: T, options: Options): T {
  const baseTest: BaseTestType = base;
  const test = baseTest.extend<{performanceCollector: PerformanceCollector | undefined}>({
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
