import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  defaultDebuggingPort,
} from '@test-metrics/core';
import {
  perWorkerDebuggingPort,
} from './per-worker-debugging-port.extension';
import {
  DebuggingPortFixture,
  type LaunchOptions,
} from './per-worker-debugging-port.extension.fixture';

/**
 * Run the launch options fixture of a worker and return the launch options it provides
 */
async function launchOptionsOf(fixtures: ReturnType<typeof perWorkerDebuggingPort>, launchOptions: LaunchOptions, parallelIndex: number): Promise<LaunchOptions> {
  const [fixture, settings] = new DebuggingPortFixture(fixtures).launchOptions;
  expect(settings).toStrictEqual({scope: 'worker'});

  let provided: LaunchOptions = {};
  await fixture({launchOptions}, async value => {
    provided = value;
  }, {parallelIndex});
  return provided;
}

describe('Per worker debugging port', () => {
  it('should launch every worker with its own port and keep the other options', async () => {
    const launchOptions = {headless: true, args: ['--remote-debugging-port=9222', '--mute-audio']};

    expect(await launchOptionsOf(perWorkerDebuggingPort(), launchOptions, 0)).toStrictEqual({headless: true, args: ['--mute-audio', `--remote-debugging-port=${defaultDebuggingPort}`]});
    expect(await launchOptionsOf(perWorkerDebuggingPort(), launchOptions, 3)).toStrictEqual({headless: true, args: ['--mute-audio', '--remote-debugging-port=9225']});
  });

  it('should use the configured base port without arguments', async () => {
    expect(await launchOptionsOf(perWorkerDebuggingPort({base: 9400}), {}, 1)).toStrictEqual({args: ['--remote-debugging-port=9401']});
  });
});
