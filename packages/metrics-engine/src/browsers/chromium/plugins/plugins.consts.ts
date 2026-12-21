import {
  heapGarbageCollectorPlugin,
} from './heap-garbage-collect/heap-garbage-collect.plugin';
import {
  heapProfilerDomainPlugin,
} from './heap-profiler-domain/heap-profiler-domain.plugin';
import {
  networkDomainPlugin,
} from './network-domain/network-domain.plugin';
import {
  pageDomainPlugin,
} from './page-domain/page-domain.plugin';
import {
  createThrottlingPlugin,
} from './throttling/throttling.plugin';
import {
  performanceDomainPlugin,
} from './performance-domain/performance-domain.plugin';
import {
  profilerDomainPlugin,
} from './profiler-domain/profiler-domain.plugin';
import {
  runtimeDomainPlugin,
} from './runtime-domain/runtime-domain.plugin';

export const nativeChromiumPlugins = {
  heapGarbageCollectorPlugin,
  heapProfilerDomainPlugin,
  networkDomainPlugin,
  pageDomainPlugin,
  performanceDomainPlugin,
  profilerDomainPlugin,
  runtimeDomainPlugin,
  createThrottlingPlugin,
} as const;
