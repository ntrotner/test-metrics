/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the result keys of the reporter */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  type ResultAccumulator,
  buildHar,
  type NetworkRequestRecord,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

const record = (url: string, wallTime: number, encodedDataLength: number, extra: Partial<NetworkRequestRecord> = {}): NetworkRequestRecord => ({
  requestId: url, url, method: 'GET', requestHeaders: {}, resourceType: 'Script', documentUrl: 'https://shop.com/', wallTime, timestamp: wallTime, status: 200, encodedDataLength, endTimestamp: wallTime + 0.2, ...extra,
});

describe('Waterfall presenter', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waterfall-presenter-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  const chunk = (stepName: string, harFile: string): ResultAccumulator => ({
    case: {
      TEST_CASE_PARENT: {
        name: ' > chromium > shop.spec.ts > Checkout', startMetrics: [], stopMetrics: [], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0,
      },
      [stepName]: {
        name: stepName, startMetrics: [], stopMetrics: [{metric: {harFile, totalNetworkRequests: 2}}], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0,
      },
    },
  });

  it('should render a waterfall and the domains of every HAR file', async () => {
    const harFile = path.join(outputDir, 'har', 'step.har');
    fs.mkdirSync(path.dirname(harFile));
    fs.writeFileSync(harFile, JSON.stringify(buildHar([
      record('https://shop.com/app.js', 1000, 2048),
      record('https://cdn.ads.net/<ad>.js', 1000.5, 1_048_576 * 2, {errorText: 'net::ERR_BLOCKED'}),
    ], {id: 'page_1', title: 'Open'}, {name: 'test', version: '1'})));
    const presenter = new nativePresenters.waterfallPresenter({outputDir, outputFile: 'waterfall.html'});

    await presenter.write(chunk('Open <cart>', harFile));
    await presenter.write(chunk('Pay', path.join(outputDir, 'missing.har')));
    expect(await presenter.close()).toBe(true);

    const html = fs.readFileSync(path.join(outputDir, 'waterfall.html'), 'utf8');
    // Every part is in the report, the list names the missing ones
    expect([
      '<h2>chromium &gt; shop.spec.ts &gt; Checkout &rsaquo; Open &lt;cart&gt;</h2>',
      '2 request(s) in 700 ms · <a href="har/step.har">HAR file</a>',
      'https://cdn.ads.net/&lt;ad&gt;.js',
      'net::ERR_BLOCKED',
      '<td>cdn.ads.net</td><td class="number">1</td><td class="number">2.0 MB</td>',
      '<td>shop.com</td><td class="number">1</td><td class="number">2.0 kB</td>',
      'Unreadable HAR file',
    ].filter(part => !html.includes(part))).toStrictEqual([]);
    expect(html).not.toContain('cdn.jsdelivr.net');

    await presenter.delete();
    expect(fs.existsSync(path.join(outputDir, 'waterfall.html'))).toBe(false);
  });

  it('should render the same waterfall whether the measurements carry snapshots or not', async () => {
    const harFile = path.join(outputDir, 'step.har');
    fs.writeFileSync(harFile, JSON.stringify(buildHar([record('https://shop.com/app.js', 1000, 2048)], {id: 'page_1', title: 'Open'}, {name: 'test', version: '1'})));
    const render = async (written: ResultAccumulator) => {
      const presenter = new nativePresenters.waterfallPresenter({outputDir, outputFile: 'waterfall.html'});
      await presenter.write(written);
      await presenter.close();
      return fs.readFileSync(path.join(outputDir, 'waterfall.html'), 'utf8');
    };

    const plain = chunk('Open', harFile);
    const withSnapshots = structuredClone(plain);
    withSnapshots['case']!['Open']!.stopMetrics[0]!.snapshots = {store: {cart: [1, 2]}, harFile: 'not a file'};

    expect(await render(withSnapshots)).toStrictEqual(await render(plain));
  });

  it('should report a HAR file without entries as unreadable', async () => {
    const harFile = path.join(outputDir, 'step.har');
    fs.writeFileSync(harFile, JSON.stringify({log: {}}));
    const presenter = new nativePresenters.waterfallPresenter({outputDir, outputFile: 'waterfall.html'});

    await presenter.write(chunk('Open', harFile));
    expect(await presenter.close()).toBe(true);
    expect(fs.readFileSync(path.join(outputDir, 'waterfall.html'), 'utf8')).toContain('No list of entries');
  });

  it('should explain how to get waterfalls without HAR files', async () => {
    const presenter = new nativePresenters.waterfallPresenter({outputDir, outputFile: 'waterfall.html'});

    expect(await presenter.close()).toBe(true);
    expect(fs.readFileSync(path.join(outputDir, 'waterfall.html'), 'utf8')).toContain('No HAR files');
  });

  it('should report a failure to write', async () => {
    const presenter = new nativePresenters.waterfallPresenter({outputDir: path.join(outputDir, 'missing'), outputFile: 'waterfall.html'});

    expect(await presenter.close()).toBe(false);
  });
});
