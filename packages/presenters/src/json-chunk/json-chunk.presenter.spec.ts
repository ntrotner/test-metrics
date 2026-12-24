/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the result keys of the reporter */
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import {
  Logger,
  type PresenterWriter,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

/**
 * Chunk of the test `key` with one measurement
 *
 * @param key key of the test
 * @param name name of the measurement
 */
function chunk(key: string, name = key): ResultAccumulator {
  return {
    [key]: {
      TEST_PARENT_KEY: {
        name, startMeasurement: 1, endMeasurement: 2, startMetrics: [], stopMetrics: [], samplingMetrics: [],
      },
    },
  };
}

describe('Json chunk presenter', () => {
  describe('JsonChunkPresenter', () => {
    let jsonChunkWriter: PresenterWriter;
    let outputDir: string;

    const readOutput = () => fs.readFileSync(path.join(outputDir, 'output.json'), 'utf8');

    beforeEach(() => {
      outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'json-chunk-presenter-'));
      jsonChunkWriter = new nativePresenters.jsonChunkPresenter({outputDir, outputFile: 'output.json'});
    });

    afterEach(async () => {
      await jsonChunkWriter.close();
      fs.rmSync(outputDir, {recursive: true, force: true});
    });

    it('should write to file', async () => {
      const success = await jsonChunkWriter.write(chunk('key'));
      await jsonChunkWriter.close();

      expect(success).toBe(true);
    });

    it('should fail when object is not serializable', async () => {
      // @ts-expect-error -- a value that JSON can't serialize
      const success = await jsonChunkWriter.write({key: 2n});
      await jsonChunkWriter.close();

      expect(success).toStrictEqual(false);
    });

    it('should write the entries as one JSON array, in the order they were written', async () => {
      await jsonChunkWriter.write(chunk('first'));
      await jsonChunkWriter.write(chunk('second'));
      await jsonChunkWriter.close();

      expect(readOutput()).toBe('[{"first":{"TEST_PARENT_KEY":{"name":"first","startMeasurement":1,"endMeasurement":2,"startMetrics":[],"stopMetrics":[],"samplingMetrics":[]}}},'
        + '{"second":{"TEST_PARENT_KEY":{"name":"second","startMeasurement":1,"endMeasurement":2,"startMetrics":[],"stopMetrics":[],"samplingMetrics":[]}}}]');
    });

    it('should write the snapshots of a measurement as they were recorded', async () => {
      const snapshots = {store: {cart: [{sku: 'a-1', quantity: 2}], user: null}, actions: ['add', 'checkout']};
      const withSnapshots = chunk('key');
      withSnapshots['key']!['TEST_PARENT_KEY']!.stopMetrics.push({id: 'page', metric: {JSHeapUsedSize: 1}, snapshots});

      expect(await jsonChunkWriter.write(withSnapshots)).toBe(true);
      await jsonChunkWriter.close();

      expect(JSON.parse(readOutput())).toStrictEqual([withSnapshots]);
    });

    it('should write an empty array without entries', async () => {
      await jsonChunkWriter.close();

      expect(readOutput()).toBe('[]');
    });

    it('should leave out an entry that is not serializable and keep the file valid JSON', async () => {
      const circular = chunk('circular');
      Object.assign(circular['circular']!['TEST_PARENT_KEY']!, {self: circular});

      expect(await jsonChunkWriter.write(circular)).toBe(false);
      expect(await jsonChunkWriter.write(chunk('valid'))).toBe(true);
      expect(await jsonChunkWriter.write(circular)).toBe(false);
      await jsonChunkWriter.close();

      expect(JSON.parse(readOutput())).toStrictEqual([chunk('valid')]);
    });

    it('should wait for the file to drain and keep every entry of large writes', async () => {
      // Each entry exceeds the buffer of the file stream, so every write waits for the drain
      const large = 'x'.repeat(256 * 1024);
      const results = await Promise.all(['entry1', 'entry2', 'entry3'].map(async key => jsonChunkWriter.write(chunk(key, large))));
      await jsonChunkWriter.close();

      expect(results).toStrictEqual([true, true, true]);
      expect(JSON.parse(readOutput())).toStrictEqual([chunk('entry1', large), chunk('entry2', large), chunk('entry3', large)]);
    });

    it('should keep the entries if a worker process loads the config again while the report is written', async () => {
      // Exceeds the buffer of the file stream, so the entry is in the file once the write is done
      const large = chunk('first', 'x'.repeat(256 * 1024));
      await jsonChunkWriter.write(large);

      // Playwright evaluates the config, and so this constructor, in every worker, also after a failed test
      const presenterOfWorker = new nativePresenters.jsonChunkPresenter({outputDir, outputFile: 'output.json'});
      await new Promise(resolve => {
        setTimeout(resolve, 100);
      });
      await jsonChunkWriter.write(chunk('second'));
      await jsonChunkWriter.close();

      expect(presenterOfWorker).toBeDefined();
      expect(JSON.parse(readOutput())).toStrictEqual([large, chunk('second')]);
    });

    it('should refuse writes after close and close only once', async () => {
      await jsonChunkWriter.write(chunk('key'));

      expect(await jsonChunkWriter.close()).toBe(true);
      expect(await jsonChunkWriter.write(chunk('late'))).toBe(false);
      expect(await jsonChunkWriter.close()).toBe(true);
      expect(JSON.parse(readOutput())).toStrictEqual([chunk('key')]);
    });

    it('should delete file', async () => {
      await jsonChunkWriter.write(chunk('key'));
      await new Promise(resolve => {
        setTimeout(resolve, 2000);
      });
      const success = await jsonChunkWriter.delete();

      expect(success).toStrictEqual(true);
    });

    describe('with an outputDir that does not exist', () => {
      let logError: MockInstance<typeof Logger.error>;
      let filePath: string;

      beforeEach(() => {
        const missingDir = path.join(outputDir, 'missing');
        filePath = path.join(missingDir, 'output.json');
        jsonChunkWriter = new nativePresenters.jsonChunkPresenter({outputDir: missingDir, outputFile: 'output.json'});
        logError = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
      });

      afterEach(() => {
        logError.mockRestore();
      });

      it('should fail every write and close, and log the reason once', async () => {
        const results = [
          await jsonChunkWriter.write(chunk('first')),
          await jsonChunkWriter.write(chunk('second')),
          await jsonChunkWriter.close(),
          await jsonChunkWriter.close(),
        ];

        expect(results).toStrictEqual([false, false, false, false]);
        expect(logError).toHaveBeenCalledTimes(1);
        expect(logError.mock.calls[0]!.join(' ')).toContain(filePath);
      });

      it('should fail to close without entries', async () => {
        expect(await jsonChunkWriter.close()).toBe(false);
      });

      it('should fail to delete', async () => {
        await jsonChunkWriter.write(chunk('key'));

        expect(await jsonChunkWriter.delete()).toBe(false);
      });
    });
  });
});
