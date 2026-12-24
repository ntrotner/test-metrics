import {
  testCaseParent,
  type ResultAccumulator,
  type SnapshotMap,
  type TargetMetric,
  type TestPerformance,
  unthrottledDescription,
  entityDurationMetric,
  shardCurrentMetadataKey,
  shardTotalMetadataKey,
} from '@test-metrics/core';
import {
  ignoredMetrics,
} from '../../../comparison/comparison.consts';
import {
  classifyMetric,
} from '../classify-metric';
import {
  type EntitySummary,
  type LongAnimationFrameScript,
  type MetricSummary,
  type RunSummary,
  type WebVitalsAttribution,
} from '../../../comparison/comparison.interfaces';
import {
  isLongAnimationFrameScript,
  isShardPosition,
} from '../../../comparison/comparison.guards';
import {
  mergeRepeats,
} from '../merge-repeats';
import {
  summarizeSignatures,
} from '../signature-diff';
import {
  type Observation,
  type Point,
  summarizeMetric,
  summarizeTotals,
} from '../summarize-metric';
import {
  type MeasurementMoment,
  type RawEntity,
  type RunSummarySettings,
  type TimedSnapshot,
  type Timelines,
} from './summarize-run.interfaces';
import {
  snapshotPhaseOrder,
} from './summarize-run.consts';

/**
 * Record every metric of a measurement as an observation of the entity
 *
 * @param entity merged test or step
 * @param metrics metrics of a measurement
 * @param time time of the measurement
 */
function addObservations(entity: RawEntity, metrics: TargetMetric[], time: number): void {
  for (const targetMetric of metrics) {
    entity.observations.push({time, target: targetMetric.id ?? 'default', metric: targetMetric.metric});
  }
}

/**
 * Whether a measurement is not earlier than the one a snapshot was recorded at, by time and then by phase
 *
 * @param moment moment of the new measurement
 * @param recorded snapshot recorded so far, if any
 */
function isNotEarlier(moment: MeasurementMoment, recorded: TimedSnapshot | undefined): boolean {
  return recorded === undefined || moment.time > recorded.time || (moment.time === recorded.time && moment.phase >= recorded.phase);
}

/**
 * Keep the latest snapshot per target and name. A later measurement wins, on the same time the later phase
 * (stop over sampling over start) whatever the order of the chunks, and on the same phase the later arrival.
 *
 * @param entity merged test or step
 * @param metrics metrics of a measurement
 * @param moment time and phase of the measurement
 */
function addSnapshots(entity: RawEntity, metrics: TargetMetric[], moment: MeasurementMoment): void {
  for (const targetMetric of metrics) {
    const target = targetMetric.id ?? 'default';
    const snapshots = entity.snapshots.get(target) ?? new Map<string, TimedSnapshot>();
    for (const [name, value] of Object.entries(targetMetric.snapshots ?? {})) {
      if (isNotEarlier(moment, snapshots.get(name))) {
        snapshots.set(name, {...moment, value});
      }
    }

    entity.snapshots.set(target, snapshots);
  }
}

/**
 * Latest snapshot per target and name without their times, only for targets that recorded any
 *
 * @param raw merged test or step
 */
function summarizeSnapshots(raw: RawEntity): Record<string, SnapshotMap> | undefined {
  const snapshots = [...raw.snapshots]
    .filter(([, timedSnapshots]) => timedSnapshots.size > 0)
    .map(([target, timedSnapshots]) => [target, Object.fromEntries([...timedSnapshots].map(([name, {value}]) => [name, value]))] as const);
  return snapshots.length > 0 ? Object.fromEntries(snapshots) : undefined;
}

/**
 * Keep every finite stop value of the entity.
 * Budgets check every final value on its own, so they are kept apart from the condensed metrics.
 *
 * @param entity merged test or step
 * @param metrics stop metrics of a chunk
 */
function addFinalMetrics(entity: RawEntity, metrics: TargetMetric[]): void {
  for (const [metricName, value] of metrics.flatMap(targetMetric => Object.entries(targetMetric.metric))) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      entity.finalMetrics[metricName] = [...(entity.finalMetrics[metricName] ?? []), value];
    }
  }
}

/**
 * Merge one chunk of a test or step into its entity
 *
 * @param entity merged test or step
 * @param performance chunk of the test or step
 */
function addPerformance(entity: RawEntity, performance: TestPerformance): void {
  entity.firstSeen = Math.min(entity.firstSeen, performance.startMeasurement);
  if (performance.startMetrics.length > 0 || performance.startMeasurementOffset !== undefined) {
    entity.start = performance.startMeasurement;
  }

  if (performance.stopMetrics.length > 0 || (performance.endMeasurementOffset !== undefined && performance.samplingMetrics.length === 0)) {
    entity.end = performance.endMeasurement;
  }

  addObservations(entity, performance.startMetrics, performance.startMeasurement);
  addObservations(entity, performance.samplingMetrics, performance.endMeasurement);
  addObservations(entity, performance.stopMetrics, performance.endMeasurement);
  addFinalMetrics(entity, performance.stopMetrics);
  addSnapshots(entity, performance.startMetrics, {time: performance.startMeasurement, phase: snapshotPhaseOrder.start});
  addSnapshots(entity, performance.samplingMetrics, {time: performance.endMeasurement, phase: snapshotPhaseOrder.sampling});
  addSnapshots(entity, performance.stopMetrics, {time: performance.endMeasurement, phase: snapshotPhaseOrder.stop});
}

/**
 * Merge all chunks of the same test or step
 *
 * @param chunks json chunks of a run
 */
function mergeChunks(chunks: ResultAccumulator[]): RawEntity[] {
  const entities = new Map<string, RawEntity>();
  const performances = chunks.flatMap(chunk => Object.entries(chunk)
    .flatMap(([caseId, steps]) => Object.entries(steps).map(([stepId, performance]) => ({caseId, stepId, performance}))));

  for (const {caseId, stepId, performance} of performances) {
    const key = `${caseId}|${stepId}`;
    const entity = entities.get(key) ?? {
      caseId,
      stepId,
      name: performance.name,
      start: undefined,
      end: undefined,
      firstSeen: performance.startMeasurement,
      observations: [],
      finalMetrics: {},
      snapshots: new Map(),
    };

    addPerformance(entity, performance);
    entities.set(key, entity);
  }

  return [...entities.values()];
}

/**
 * Collect all numeric observations of a run, as counters and gauges continue across tests and steps
 *
 * @param rawEntities merged tests and steps
 */
function buildTimelines(rawEntities: RawEntity[]): Timelines {
  const timelines: Timelines = new Map();
  for (const observation of rawEntities.flatMap(entity => entity.observations)) {
    const metrics = timelines.get(observation.target) ?? new Map<string, Point[]>();
    for (const [metricName, value] of Object.entries(observation.metric)) {
      if (typeof value !== 'number' || Number.isNaN(value) || ignoredMetrics.has(metricName) || classifyMetric(metricName) === 'total') {
        continue;
      }

      const points = metrics.get(metricName) ?? [];
      points.push({time: observation.time, value});
      metrics.set(metricName, points);
    }

    timelines.set(observation.target, metrics);
  }

  for (const metrics of timelines.values()) {
    for (const points of metrics.values()) {
      points.sort((a, b) => a.time - b.time);
    }
  }

  return timelines;
}

/**
 * Time window of a test or step, falling back to its observations if start or stop wasn't recorded
 *
 * @param raw merged test or step
 */
function timeWindowOf(raw: RawEntity): {start: number; end: number} {
  const times = raw.observations.map(observation => observation.time);
  const start = raw.start ?? (times.length > 0 ? Math.min(...times) : raw.firstSeen);
  const end = raw.end ?? (times.length > 0 ? Math.max(...times) : raw.firstSeen);
  return {start, end: Math.max(start, end)};
}

/**
 * Attribution, slowest scripts, final values and signatures of an entity, each only if it has any
 *
 * @param raw merged test or step
 */
function summarizeDetails(raw: RawEntity): Pick<EntitySummary, 'attribution' | 'longAnimationFrameScripts' | 'finalMetrics' | 'signatures' | 'snapshots'> {
  const attribution = summarizeAttribution(raw.observations);
  const longAnimationFrameScripts = summarizeLongAnimationFrameScripts(raw.observations);
  const snapshots = summarizeSnapshots(raw);
  const signatures = summarizeSignatures(raw.observations);
  return {
    ...(attribution ? {attribution} : {}),
    ...(longAnimationFrameScripts ? {longAnimationFrameScripts} : {}),
    ...(signatures ? {signatures} : {}),
    ...(Object.keys(raw.finalMetrics).length > 0 ? {finalMetrics: raw.finalMetrics} : {}),
    ...(snapshots ? {snapshots} : {}),
  };
}

/**
 * Timelines of every metric across all entities, one list of points per target and entity
 *
 * @param rawEntities merged tests and steps
 */
function metricTimelinesOf(rawEntities: RawEntity[]): Map<string, Point[][]> {
  const metricTimelines = new Map<string, Point[][]>();
  for (const [metricName, points] of [...buildTimelines(rawEntities).values()].flatMap(metrics => [...metrics])) {
    metricTimelines.set(metricName, [...(metricTimelines.get(metricName) ?? []), points]);
  }

  return metricTimelines;
}

/**
 * Duration, metrics within the time window and totals of a test or step
 *
 * @param raw merged test or step
 * @param metricTimelines timelines of every metric
 * @param bandPercentile percentile of the lower band
 */
function summarizeEntityMetrics(raw: RawEntity, metricTimelines: Map<string, Point[][]>, bandPercentile: number): {duration: number; metrics: Record<string, MetricSummary>} {
  const {start, end} = timeWindowOf(raw);
  const duration = end - start;
  const metrics: Record<string, MetricSummary> = {
    [entityDurationMetric]: {
      kind: 'cumulative', value: duration, lower: duration, upper: duration, median: duration, observations: 1,
    },
  };
  for (const [metricName, pointsPerTarget] of metricTimelines) {
    const summary = summarizeMetric(metricName, pointsPerTarget, {start, end, bandPercentile});
    if (summary) {
      metrics[metricName] = summary;
    }
  }

  return {duration, metrics: Object.assign(metrics, summarizeTotals(raw.observations))};
}

/**
 * Position of every entity within its test: the occurrence of its name and the order of the step.
 * The same step name can occur multiple times within a test.
 *
 * @param rawEntities merged tests and steps, sorted by their start
 */
function positionsOf(rawEntities: RawEntity[]): Map<RawEntity, {occurrence: number; order: number}> {
  const occurrences = new Map<string, number>();
  const stepCounts = new Map<string, number>();
  return new Map(rawEntities.map(raw => {
    const occurrenceKey = `${raw.caseId}|${raw.name}`;
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    occurrences.set(occurrenceKey, occurrence + 1);
    if (raw.stepId === testCaseParent) {
      return [raw, {occurrence, order: 0}];
    }

    const order = (stepCounts.get(raw.caseId) ?? 0) + 1;
    stepCounts.set(raw.caseId, order);
    return [raw, {occurrence, order}];
  }));
}

/**
 * Condense the chunks of a run into comparable entities
 *
 * @param chunks json chunks of a run
 * @param bandPercentile percentile of the lower band
 */
export function summarizeEntities(chunks: ResultAccumulator[], bandPercentile: number): Record<string, EntitySummary> {
  const rawEntities = mergeChunks(chunks);
  const metricTimelines = metricTimelinesOf(rawEntities);
  const testNames = new Map(rawEntities
    .filter(entity => entity.stepId === testCaseParent)
    .map(entity => [entity.caseId, entity.name]));

  const sorted = rawEntities.toSorted((a, b) => (a.start ?? a.firstSeen) - (b.start ?? b.firstSeen));
  const positions = positionsOf(sorted);
  const entities: Record<string, EntitySummary> = {};
  for (const raw of sorted) {
    const isTest = raw.stepId === testCaseParent;
    const {occurrence, order} = positions.get(raw) ?? {occurrence: 0, order: 0};
    const {duration, metrics} = summarizeEntityMetrics(raw, metricTimelines, bandPercentile);
    const key = isTest ? raw.caseId : `${raw.caseId}|${raw.name}|${occurrence}`;
    entities[key] = {
      key,
      kind: isTest ? 'test' : 'step',
      testId: raw.caseId,
      testName: testNames.get(raw.caseId) ?? raw.caseId,
      stepName: isTest ? undefined : raw.name,
      occurrence: isTest || occurrence === 0 ? undefined : occurrence,
      order,
      duration,
      metrics,
      ...summarizeDetails(raw),
    };
  }

  return entities;
}

/**
 * Throttling a run was measured under, taken from the first test that recorded it
 *
 * @param chunks json chunks of a run
 */
function conditionsOf(chunks: ResultAccumulator[]): string {
  for (const chunk of chunks) {
    for (const steps of Object.values(chunk)) {
      const description = steps[testCaseParent]?.conditions?.description;
      if (typeof description === 'string') {
        return description;
      }
    }
  }

  return unthrottledDescription;
}

/**
 * Repeat index per test id, for tests that recorded their execution
 *
 * @param chunks json chunks of a run
 */
function repeatsOf(chunks: ResultAccumulator[]): Map<string, number> {
  const repeats = new Map<string, number>();
  for (const chunk of chunks) {
    for (const [caseId, steps] of Object.entries(chunk)) {
      const repeatEachIndex = steps[testCaseParent]?.execution?.repeatEachIndex;
      if (typeof repeatEachIndex === 'number') {
        repeats.set(caseId, repeatEachIndex);
      }
    }
  }

  return repeats;
}

/**
 * Metadata of a run without the shard keys the reporter adds, and the shard they describe if they are valid
 *
 * @param metadata metadata of the first test of a run
 */
function splitShard(metadata: Record<string, string>): Pick<RunSummary, 'metadata' | 'shard'> {
  const {[shardCurrentMetadataKey]: current, [shardTotalMetadataKey]: total, ...rest} = metadata;
  const shard = {current: Number(current), total: Number(total)};
  return isShardPosition(shard) ? {metadata: rest, shard} : {metadata: rest};
}

/**
 * Metadata and shard of a run, taken from the first test that recorded them
 *
 * @param chunks json chunks of a run
 */
export function metadataOf(chunks: ResultAccumulator[]): Pick<RunSummary, 'metadata' | 'shard'> {
  for (const chunk of chunks) {
    for (const steps of Object.values(chunk)) {
      const metadata = steps[testCaseParent]?.metadata;
      if (metadata && typeof metadata === 'object') {
        return splitShard(metadata);
      }
    }
  }

  return {};
}

/**
 * Cause of the Web Vitals of an entity, taken from its latest observation that contains it
 *
 * @param observations observations of an entity
 */
function summarizeAttribution(observations: Observation[]): WebVitalsAttribution | undefined {
  const latest = (key: string) => observations
    .filter(observation => typeof observation.metric[key] === 'string')
    .toSorted((a, b) => b.time - a.time)
    .at(0)?.metric;

  const attribution: WebVitalsAttribution = {};
  const lcp = latest('lcpElement');
  if (lcp) {
    attribution.lcp = {element: String(lcp['lcpElement']), url: String(lcp['lcpUrl'] ?? '')};
  }

  const cls = latest('clsLargestShiftSource');
  if (cls) {
    attribution.cls = {source: String(cls['clsLargestShiftSource'])};
  }

  const inp = latest('inpTarget');
  if (inp) {
    attribution.inp = {target: String(inp['inpTarget']), eventType: String(inp['inpEventType'] ?? '')};
  }

  return Object.keys(attribution).length > 0 ? attribution : undefined;
}

/**
 * Scripts of the latest long animation frames measurement of an entity
 *
 * @param observations observations of an entity
 */
function summarizeLongAnimationFrameScripts(observations: Observation[]): LongAnimationFrameScript[] | undefined {
  const latest = observations
    .filter(observation => typeof observation.metric['loafTopScripts'] === 'string')
    .toSorted((a, b) => b.time - a.time)
    .at(0);
  if (!latest) {
    return undefined;
  }

  try {
    const scripts: unknown = JSON.parse(String(latest.metric['loafTopScripts']));
    return Array.isArray(scripts) && scripts.length > 0 && scripts.every(script => isLongAnimationFrameScript(script)) ? scripts : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Condense the json chunks of a run
 *
 * @param chunks json chunks of the run
 * @param settings record name, band percentile and fallback start of the run
 */
export function summarizeRun(chunks: ResultAccumulator[], {file, bandPercentile, fallbackStartedAt}: RunSummarySettings): RunSummary {
  const measurements = chunks.flatMap(chunk => Object.values(chunk).flatMap(steps => Object.values(steps).map(performance => performance.startMeasurement)))
    .filter(value => typeof value === 'number');

  return {
    id: file.replace(/\.json$/, ''),
    file,
    startedAt: measurements.length > 0 ? Math.min(...measurements) : fallbackStartedAt,
    conditions: conditionsOf(chunks),
    ...metadataOf(chunks),
    entities: mergeRepeats(summarizeEntities(chunks, bandPercentile), repeatsOf(chunks), bandPercentile),
  };
}

/**
 * Metrics a run has to contain that it lacks
 *
 * @param run summary of the run
 * @param requiredMetrics metrics that have to be present
 */
export function missingMetricsOf(run: RunSummary, requiredMetrics: string[]): string[] {
  const metricNames = new Set(Object.values(run.entities).flatMap(entity => [...Object.keys(entity.metrics), ...Object.keys(entity.finalMetrics ?? {})]));
  return requiredMetrics.filter(metric => !metricNames.has(metric));
}
