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
} from '.';

describe('Logger', () => {
  let log: MockInstance;

  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    log.mockRestore();
  });

  it.each([
    ['info', '[info]'],
    ['warning', '[warning]'],
    ['error', '[error]'],
  ] as const)('should log %s with prefix and level', (level, label) => {
    Logger[level]('message', 'a', 'b');

    expect(log).toHaveBeenCalledWith('[PerformanceLogger]', expect.any(String), label, 'message', 'a, b');
  });

  it('should write a raw line once, without prefix, timestamp or level', () => {
    Logger.raw('::error title=Budget violation::message');

    expect(log).toHaveBeenCalledExactlyOnceWith('::error title=Budget violation::message');
  });

  it('should log to stderr after writeToStandardError, raw lines included, keeping stdout for the output of a command line', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Logger.writeToStandardError();
    Logger.warning('message');
    Logger.raw('::warning title=Budget violation::message');

    expect({log: log.mock.calls.length, error: error.mock.calls.length}).toStrictEqual({log: 0, error: 2});
  });
});
