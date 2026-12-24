import {
  cssDomainPlugin,
} from './css-domain/css-domain.plugin';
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
import {
  storeActionsScriptPlugin,
} from './store-actions-script/store-actions-script.plugin';

export const nativeChromiumPlugins = {
  cssDomainPlugin,
  heapGarbageCollectorPlugin,
  heapProfilerDomainPlugin,
  networkDomainPlugin,
  pageDomainPlugin,
  performanceDomainPlugin,
  profilerDomainPlugin,
  runtimeDomainPlugin,
  storeActionsScriptPlugin,
  createThrottlingPlugin,
} as const;
