import type CDP from 'chrome-remote-interface';
import type Protocol from 'devtools-protocol/types/protocol';
import {
  type Metric,
  microsecondsToMilliseconds,
  enhanceGarbageCollectionPlugin,
  assignConfig,
  Lock,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  runObserverCommand,
  startLocked,
} from '../../../../helpers/performance/observer-command';
import {
  type CpuProfilerObserverOptions,
  type CpuProfileSummary,
} from './cpu-profiler.interfaces';

/**
 * Profiles the CPU between the start and the stop of a test or step and reports how much of it was busy
 */
export class CpuProfilerObserver implements ChromiumMetricObserver {
  public readonly name = 'cpuProfiler';
  public readonly plugins = [
    nativeChromiumPlugins.profilerDomainPlugin,
  ];

  private readonly options: CpuProfilerObserverOptions = {
    triggerGarbageCollectionOnObserve: true,
    samplingIntervalInMicroseconds: 1000,
  };

  private readonly startLock = new Lock();

  constructor(options?: Partial<CpuProfilerObserverOptions>) {
    assignConfig(this.options, options);
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await startLocked('CpuProfilerObserver', this.startLock, async () => {
      await developmentTools.Profiler.setSamplingInterval({interval: this.options.samplingIntervalInMicroseconds});
      await developmentTools.Profiler.start();
    });
  }

  /**
   * @inheritdoc
   */
  public async onSampling(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await runObserverCommand('CpuProfilerObserver', 'onStop', async () => {
      const {profile} = await developmentTools.Profiler.stop();
      Object.assign(accumulator, this.summarizeCpuProfile(profile));
    });
  }

  /**
   * Condense a V8 CPU profile into the time spent per category
   *
   * @param profile V8 CPU profile
   */
  private summarizeCpuProfile(profile: Protocol.Profiler.Profile): CpuProfileSummary {
    const functionNames = new Map(profile.nodes.map(node => [node.id, node.callFrame.functionName]));
    const samples = profile.samples ?? [];
    const timeDeltas = profile.timeDeltas ?? [];
    const times = {
      script: 0, garbageCollector: 0, program: 0, idle: 0,
    };

    let timestamp = profile.startTime;
    for (const [index, nodeId] of samples.entries()) {
      timestamp += timeDeltas[index] ?? 0;
      const nextTimestamp = index + 1 < samples.length ? timestamp + (timeDeltas[index + 1] ?? 0) : profile.endTime;
      const duration = Math.max(0, nextTimestamp - timestamp);
      const functionName = functionNames.get(nodeId);

      switch (functionName) {
        case '(idle)': {
          times.idle += duration;
          break;
        }

        case '(garbage collector)': {
          times.garbageCollector += duration;
          break;
        }

        case '(program)':
        case '(root)': {
          times.program += duration;
          break;
        }

        case undefined: {
          times.script += duration;
          break;
        }

        default: {
          times.script += duration;
        }
      }
    }

    return {
      cpuProfileDuration: microsecondsToMilliseconds(profile.endTime - profile.startTime),
      cpuProfileSampleCount: samples.length,
      cpuProfileActiveTime: microsecondsToMilliseconds(times.script + times.garbageCollector + times.program),
      cpuProfileScriptTime: microsecondsToMilliseconds(times.script),
      cpuProfileGarbageCollectorTime: microsecondsToMilliseconds(times.garbageCollector),
      cpuProfileProgramTime: microsecondsToMilliseconds(times.program),
      cpuProfileIdleTime: microsecondsToMilliseconds(times.idle),
    };
  }
}
