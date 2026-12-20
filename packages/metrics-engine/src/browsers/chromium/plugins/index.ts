import {
  heapGarbageCollectorPlugin,
} from './heap-garbage-collect.plugin';
import {
  heapProfilerDomainPlugin,
} from './heap-profiler-domain.plugin';
import {
  networkDomainPlugin,
} from './network-domain.plugin';
import {
  createThrottlingPlugin,
} from './throttling.plugin';
import {
  performanceDomainPlugin,
} from './performance-domain.plugin';
import {
  profilerDomainPlugin,
} from './profiler-domain.plugin';

export const nativeChromiumPlugins = {
  heapGarbageCollectorPlugin,
  heapProfilerDomainPlugin,
  networkDomainPlugin,
  performanceDomainPlugin,
  profilerDomainPlugin,
  createThrottlingPlugin,
} as const;
