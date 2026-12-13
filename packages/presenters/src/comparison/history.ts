import {
  Buffer,
} from 'node:buffer';
import path from 'node:path';
import fs from 'node:fs';
import {
  testCaseParent,
  type ResultAccumulator,
  type TargetMetric,
  type TestPerformance,
  isResultAccumulator,
  unthrottledDescription,
  entityDurationMetric,
  median,
  percentile,
} from '@test-metrics/core';
import {
  classifyMetric,
  ignoredMetrics,
  runRecordVersion,
} from './comparison.consts';
import {
  type EntitySummary,
  type ExcludedRun,
  type MetricKind,
  type MetricSummary,
  type LongAnimationFrameScript,
  type RunRecord,
  type RunSummary,
  type WebVitalsAttribution,
} from './comparison.interfaces';

/**
 * Single metric value at a point in time
 */
type Observation = {
  time: number;
  target: string;
  metric: TargetMetric['metric'];
};

/**
 * All chunks of a test or step merged together
 */
type RawEntity = {
  caseId: string;
  stepId: string;
  name: string;
  start: number | undefined;
  end: number | undefined;
  firstSeen: number;
  observations: Observation[];

  /**
   * Numeric values of the final measurements, one per target and execution
   */
  finalMetrics: Record<string, number[]>;
};

/**
 * Result of reading a single history file
 */
export type LoadedRun = {run: RunSummary} | {excluded: ExcludedRun};

/**
 * Record every metric of a measurement as an observation of the entity
 *
 * @param entity merged test or step
 * @param metrics metrics of a measurement
 * @param time time of the measurement
 */
function addObservations(entity: RawEntity, metrics: TargetMetric[] | undefined, time: number): void {
  for (const targetMetric of metrics ?? []) {
    if (targetMetric?.metric) {
      entity.observations.push({time, target: targetMetric.id ?? 'default', metric: targetMetric.metric});
    }
  }
}

/**
 * Keep every finite stop value of the entity.
 * Budgets check every final value on its own, so they are kept apart from the condensed metrics.
 *
 * @param entity merged test or step
 * @param metrics stop metrics of a chunk
 */
function addFinalMetrics(entity: RawEntity, metrics: TargetMetric[] | undefined): void {
  for (const [metricName, value] of (metrics ?? []).flatMap(targetMetric => Object.entries(targetMetric?.metric ?? {}))) {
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
  if (performance.startMetrics?.length > 0 || performance.startMeasurementOffset !== undefined) {
    entity.start = performance.startMeasurement;
  }

  if (performance.stopMetrics?.length > 0 || (performance.endMeasurementOffset !== undefined && performance.samplingMetrics?.length === 0)) {
    entity.end = performance.endMeasurement;
  }

  addObservations(entity, performance.startMetrics, performance.startMeasurement);
  addObservations(entity, performance.samplingMetrics, performance.endMeasurement);
  addObservations(entity, performance.stopMetrics, performance.endMeasurement);
  addFinalMetrics(entity, performance.stopMetrics);
}

/**
 * Merge all chunks of the same test or step
 *
 * @param chunks json chunks of a run
 */
function mergeChunks(chunks: ResultAccumulator[]): RawEntity[] {
  const entities = new Map<string, RawEntity>();
  const performances = chunks.flatMap(chunk => Object.entries(chunk)
    .flatMap(([caseId, steps]) => Object.entries(steps ?? {}).map(([stepId, performance]) => ({caseId, stepId, performance}))));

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
    };

    addPerformance(entity, performance);
    entities.set(key, entity);
  }

  return [...entities.values()];
}

/**
 * Metric value at a point in time
 */
type Point = {time: number; value: number};

/**
 * Observations of every numeric metric per target across the whole run
 */
type Timelines = Map<string, Map<string, Point[]>>;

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
 * Estimate the value at a point in time from the surrounding observations.
 * Outside the observed range the closest observation is used, so nothing is extrapolated.
 *
 * @param points ordered observations
 * @param time point in time
 * @param kind kind of metric
 */
function valueAt(points: Point[], time: number, kind: MetricKind): number {
  if (time <= points[0].time) {
    return points[0].value;
  }

  const nextIndex = points.findIndex(point => point.time > time);
  if (nextIndex === -1) {
    return points.at(-1)!.value;
  }

  const previous = points[nextIndex - 1];
  const next = points[nextIndex];
  // A counter reset in between can't be interpolated
  if (kind === 'cumulative' && next.value < previous.value) {
    return previous.value;
  }

  return previous.value + ((next.value - previous.value) * (time - previous.time) / (next.time - previous.time));
}

/**
 * Growth of a counter, which tolerates resets of the counter
 *
 * @param values ordered values of a counter
 */
function computeGrowth(values: number[]): number {
  let growth = 0;
  for (let index = 1; index < values.length; index++) {
    const difference = values[index] - values[index - 1];
    growth += difference >= 0 ? difference : values[index];
  }

  return growth;
}

/**
 * Time weighted mean, which is independent of the amount of observations
 *
 * @param points ordered observations
 */
function computeTimeWeightedMean(points: Point[]): number {
  const totalTime = points.at(-1)!.time - points[0].time;
  if (totalTime <= 0) {
    return points.reduce((sum, point) => sum + point.value, 0) / points.length;
  }

  let area = 0;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const current = points[index];
    area += (current.time - previous.time) * (previous.value + current.value) / 2;
  }

  return area / totalTime;
}

/**
 * Percentile of weighted values, e.g. weighted by the time they were observed for
 *
 * @param values list of numbers
 * @param weights weight of each value
 * @param fraction between 0 and 1
 */
function weightedPercentile(values: number[], weights: number[], fraction: number): number {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0) {
    return percentile(values, fraction);
  }

  const order = [...values.keys()].toSorted((a, b) => values[a] - values[b]);
  let cumulativeWeight = 0;
  for (const index of order) {
    cumulativeWeight += weights[index];
    if (cumulativeWeight >= fraction * totalWeight) {
      return values[index];
    }
  }

  return values[order.at(-1)!];
}

/**
 * Condense a metric within the time window of a test or step.
 * The boundaries are estimated from the surrounding observations and gauges are weighted by time,
 * so the result doesn't depend on how many samples were taken within the window.
 *
 * @param metricName name of the metric
 * @param pointsPerTarget observations of the metric for each target
 * @param metricWindow time window of the entity
 * @param bandPercentile percentile of the lower band
 */
function summarizeMetric(metricName: string, pointsPerTarget: Point[][], metricWindow: {start: number; end: number}, bandPercentile: number): MetricSummary | undefined {
  const {start, end} = metricWindow;
  const kind = classifyMetric(metricName);
  const values: number[] = [];
  const weights: number[] = [];
  let value = 0;
  let observations = 0;

  for (const points of pointsPerTarget) {
    const inside = points.filter(point => point.time >= start && point.time <= end);
    const surrounds = points[0].time < start && points.at(-1)!.time > end;
    if (inside.length === 0 && !surrounds) {
      continue;
    }

    const window = [
      {time: start, value: valueAt(points, start, kind)},
      ...inside,
      {time: end, value: valueAt(points, end, kind)},
    ];
    observations += inside.length > 0 ? inside.length : window.length;
    if (kind === 'cumulative') {
      value += computeGrowth(window.map(point => point.value));
      continue;
    }

    value += computeTimeWeightedMean(window);
    for (const [index, point] of window.entries()) {
      values.push(point.value);
      weights.push((window[Math.min(index + 1, window.length - 1)].time - window[Math.max(index - 1, 0)].time) / 2);
    }
  }

  if (observations === 0) {
    return undefined;
  }

  const duration = end - start;
  // The growth of a counter has no spread within the entity
  const band = kind === 'cumulative'
    ? {lower: value, median: value, upper: value}
    : {
      lower: weightedPercentile(values, weights, bandPercentile),
      median: weightedPercentile(values, weights, 0.5),
      upper: weightedPercentile(values, weights, 1 - bandPercentile),
    };

  return {
    kind,
    value,
    rate: kind === 'cumulative' && duration > 0 ? value / (duration / 1000) : undefined,
    ...band,
    observations,
  };
}

/**
 * Condense metrics that are measured once for the whole test or step, like the CPU profile.
 * They only come from the own observations, as neighboring steps measure their own totals.
 *
 * @param observations observations of an entity
 */
function summarizeTotals(observations: Observation[]): Record<string, MetricSummary> {
  // Latest value per target, summed across targets
  const latest = new Map<string, Map<string, Point>>();
  for (const observation of observations) {
    for (const [metricName, value] of Object.entries(observation.metric)) {
      if (typeof value !== 'number' || Number.isNaN(value) || classifyMetric(metricName) !== 'total') {
        continue;
      }

      const perTarget = latest.get(metricName) ?? new Map<string, Point>();
      if ((perTarget.get(observation.target)?.time ?? Number.NEGATIVE_INFINITY) <= observation.time) {
        perTarget.set(observation.target, {time: observation.time, value});
      }

      latest.set(metricName, perTarget);
    }
  }

  const totals: Record<string, MetricSummary> = {};
  for (const [metricName, perTarget] of latest) {
    const value = [...perTarget.values()].reduce((sum, point) => sum + point.value, 0);
    totals[metricName] = {
      kind: 'total', value, lower: value, upper: value, median: value, observations: perTarget.size,
    };
  }

  return totals;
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
 * Attribution, slowest scripts and final values of an entity, each only if it has any
 *
 * @param raw merged test or step
 */
function summarizeDetails(raw: RawEntity): Pick<EntitySummary, 'attribution' | 'longAnimationFrameScripts' | 'finalMetrics'> {
  const attribution = summarizeAttribution(raw.observations);
  const longAnimationFrameScripts = summarizeLongAnimationFrameScripts(raw.observations);
  return {
    ...(attribution ? {attribution} : {}),
    ...(longAnimationFrameScripts ? {longAnimationFrameScripts} : {}),
    ...(Object.keys(raw.finalMetrics).length > 0 ? {finalMetrics: raw.finalMetrics} : {}),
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
    const summary = summarizeMetric(metricName, pointsPerTarget, {start, end}, bandPercentile);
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
      const description = steps?.[testCaseParent]?.conditions?.description;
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
      const repeatEachIndex = steps?.[testCaseParent]?.execution?.repeatEachIndex;
      if (typeof repeatEachIndex === 'number') {
        repeats.set(caseId, repeatEachIndex);
      }
    }
  }

  return repeats;
}

/**
 * Group the entities of repeated tests by the name of the test and the step
 *
 * @param entities entities of a run
 * @param repeats repeat index per test id
 */
function groupRepeats(entities: Record<string, EntitySummary>, repeats: Map<string, number>): EntitySummary[][] {
  const groups = new Map<string, EntitySummary[]>();
  for (const entity of Object.values(entities).filter(candidate => repeats.has(candidate.testId))) {
    const key = [entity.testName, entity.kind, entity.stepName ?? '', entity.occurrence ?? 0].join('|');
    groups.set(key, [...(groups.get(key) ?? []), entity]);
  }

  return [...groups.values()];
}

/**
 * Condense every metric of the repeats to the median, with the band across the repeats
 *
 * @param group entities of the same test or step across the repeats
 * @param bandPercentile percentile of the lower band
 */
function mergeRepeatMetrics(group: EntitySummary[], bandPercentile: number): Record<string, MetricSummary> {
  const metrics: Record<string, MetricSummary> = {};
  for (const metricName of new Set(group.flatMap(entity => Object.keys(entity.metrics)))) {
    const summaries = group.map(entity => entity.metrics[metricName]).filter(summary => summary !== undefined);
    const values = summaries.map(summary => summary.value);
    const rates = summaries.map(summary => summary.rate).filter(rate => rate !== undefined);
    metrics[metricName] = {
      kind: summaries[0].kind,
      value: median(values),
      rate: rates.length > 0 ? median(rates) : undefined,
      lower: percentile(values, bandPercentile),
      upper: percentile(values, 1 - bandPercentile),
      median: median(values),
      observations: summaries.reduce((total, summary) => total + summary.observations, 0),
    };
  }

  return metrics;
}

/**
 * Every final value of the repeats
 *
 * @param group entities of the same test or step across the repeats
 */
function mergeRepeatFinalMetrics(group: EntitySummary[]): Record<string, number[]> {
  const finalMetrics: Record<string, number[]> = {};
  for (const [metricName, values] of group.flatMap(entity => Object.entries(entity.finalMetrics ?? {}))) {
    finalMetrics[metricName] = [...(finalMetrics[metricName] ?? []), ...values];
  }

  return finalMetrics;
}

/**
 * Merge the repeats of a test, e.g. with `repeatEach`, into the entities of its first repeat.
 * Every repeat has its own test id, so they are matched by the name of the test and the step.
 * A metric is condensed to the median across the repeats, with the band across the repeats.
 *
 * @param entities entities of a run
 * @param repeats repeat index per test id
 * @param bandPercentile percentile of the lower band
 */
export function mergeRepeats(entities: Record<string, EntitySummary>, repeats: Map<string, number>, bandPercentile: number): Record<string, EntitySummary> {
  const merged = {...entities};
  for (const group of groupRepeats(entities, repeats).filter(candidate => candidate.length >= 2)) {
    const [first, ...others] = [...group].toSorted((a, b) => (repeats.get(a.testId) ?? 0) - (repeats.get(b.testId) ?? 0));
    const finalMetrics = mergeRepeatFinalMetrics(group);
    merged[first.key] = {
      ...first,
      duration: median(group.map(entity => entity.duration)),
      metrics: mergeRepeatMetrics(group, bandPercentile),
      ...(Object.keys(finalMetrics).length > 0 ? {finalMetrics} : {}),
    };
    for (const other of others) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete merged[other.key];
    }
  }

  return merged;
}

/**
 * Metadata of a run, taken from the first test that recorded it
 *
 * @param chunks json chunks of a run
 */
function metadataOf(chunks: ResultAccumulator[]): {metadata?: Record<string, string>} {
  for (const chunk of chunks) {
    for (const steps of Object.values(chunk)) {
      const metadata = steps?.[testCaseParent]?.metadata;
      if (metadata && typeof metadata === 'object') {
        return {metadata};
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
    .toSorted((a, b) => b.time - a.time)[0]?.metric;

  const attribution: WebVitalsAttribution = {};
  const lcp = latest('lcpElement');
  if (lcp) {
    attribution.lcp = {element: String(lcp.lcpElement), url: String(lcp.lcpUrl ?? '')};
  }

  const cls = latest('clsLargestShiftSource');
  if (cls) {
    attribution.cls = {source: String(cls.clsLargestShiftSource)};
  }

  const inp = latest('inpTarget');
  if (inp) {
    attribution.inp = {target: String(inp.inpTarget), eventType: String(inp.inpEventType ?? '')};
  }

  return Object.keys(attribution).length > 0 ? attribution : undefined;
}

/**
 * Whether a parsed entry of `loafTopScripts` is a script with its source and duration
 *
 * @param script parsed entry
 */
function isLongAnimationFrameScript(script: unknown): script is LongAnimationFrameScript {
  return typeof script === 'object' && script !== null && 'sourceURL' in script && 'duration' in script
    && typeof script.sourceURL === 'string' && typeof script.duration === 'number';
}

/**
 * Scripts of the latest long animation frames measurement of an entity
 *
 * @param observations observations of an entity
 */
function summarizeLongAnimationFrameScripts(observations: Observation[]): LongAnimationFrameScript[] | undefined {
  const latest = observations
    .filter(observation => typeof observation.metric.loafTopScripts === 'string')
    .toSorted((a, b) => b.time - a.time)[0];
  if (!latest) {
    return undefined;
  }

  try {
    const scripts: unknown = JSON.parse(String(latest.metric.loafTopScripts));
    return Array.isArray(scripts) && scripts.length > 0 && scripts.every(script => isLongAnimationFrameScript(script)) ? scripts : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Condense the json chunks of a run
 *
 * @param chunks json chunks of the run
 * @param file name of the compact record of the run in the history
 * @param bandPercentile percentile of the lower band
 * @param fallbackStartedAt start of the run without measurements
 */
export function summarizeRun(chunks: ResultAccumulator[], file: string, bandPercentile: number, fallbackStartedAt: number): RunSummary {
  const measurements = chunks.flatMap(chunk => Object.values(chunk).flatMap(steps => Object.values(steps ?? {}).map(performance => performance?.startMeasurement)))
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
 * Read the json chunks of the current run and condense them
 *
 * @param filePath json chunk file of the staged run
 * @param file name of the compact record of the run in the history
 * @param bandPercentile percentile of the lower band
 */
export async function readStagedRun(filePath: string, file: string, bandPercentile: number): Promise<LoadedRun> {
  let chunks: unknown;
  try {
    chunks = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    return {excluded: {file, reason: `Unreadable json: ${String(error)}`}};
  }

  const list: unknown[] = Array.isArray(chunks) ? chunks : [];
  const results = list.filter((chunk): chunk is ResultAccumulator => isResultAccumulator(chunk));
  if (!Array.isArray(chunks) || results.length !== list.length) {
    return {excluded: {file, reason: 'Not a list of json chunks'}};
  }

  const {mtimeMs} = await fs.promises.stat(filePath);
  return {run: summarizeRun(results, file, bandPercentile, mtimeMs)};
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

/**
 * Whether a value is a plain object, not null and no array
 *
 * @param value parsed value
 */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a parsed value is a test or step of a compact record
 *
 * @param value parsed value
 */
function isEntitySummary(value: unknown): value is EntitySummary {
  return isObject(value) && typeof value.key === 'string' && typeof value.testName === 'string' && isObject(value.metrics)
    && (value.finalMetrics === undefined || (isObject(value.finalMetrics) && Object.values(value.finalMetrics).every(values => Array.isArray(values))));
}

/**
 * Whether a parsed value is a compact run record of the supported version
 *
 * @param value parsed value
 */
export function isRunRecord(value: unknown): value is RunRecord {
  return isObject(value) && value.version === runRecordVersion && typeof value.id === 'string' && typeof value.file === 'string'
    && typeof value.startedAt === 'number' && (value.conditions === undefined || typeof value.conditions === 'string')
    && isObject(value.entities) && Object.values(value.entities).every(entity => isEntitySummary(entity));
}

/**
 * Compact record of a run, as written into the history
 *
 * @param run summary of the run
 */
export function toRunRecord(run: RunSummary): RunRecord {
  return {version: runRecordVersion, ...run};
}

/**
 * Whether a file starts like a json object, without reading a large legacy file of json chunks completely
 *
 * @param filePath file in the history
 */
async function startsWithObject(filePath: string): Promise<boolean> {
  const file = await fs.promises.open(filePath, 'r');
  try {
    const {buffer, bytesRead} = await file.read({buffer: Buffer.alloc(256), position: 0});
    return buffer.subarray(0, bytesRead).toString('utf8').trimStart().startsWith('{');
  } finally {
    await file.close();
  }
}

/**
 * Read a compact record of the history. Legacy json chunks and other versions are excluded, but never changed.
 *
 * @param filePath compact record of a run
 */
async function loadRunRecord(filePath: string): Promise<LoadedRun> {
  const file = path.basename(filePath);
  let record: unknown;
  try {
    if (!await startsWithObject(filePath)) {
      return {excluded: {file, reason: 'Not a compact run record, e.g. raw history of an earlier version'}};
    }

    record = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    return {excluded: {file, reason: `Unreadable json: ${String(error)}`}};
  }

  if (isObject(record) && typeof record.version === 'number' && record.version !== runRecordVersion) {
    return {excluded: {file, reason: `Unsupported run record version ${record.version}`}};
  }

  if (!isRunRecord(record)) {
    return {excluded: {file, reason: 'Not a compact run record, e.g. raw history of an earlier version'}};
  }

  const {version, ...run} = record;
  return {run};
}

/**
 * Read all compact records of the history directory, oldest first
 *
 * @param historyDir directory with the compact records
 * @param ignoredPaths files that are not part of the history
 */
export async function loadHistory(historyDir: string, ignoredPaths: string[]): Promise<{runs: RunSummary[]; excluded: ExcludedRun[]}> {
  const runs: RunSummary[] = [];
  const excluded: ExcludedRun[] = [];
  const ignored = new Set(ignoredPaths.map(filePath => path.resolve(filePath)));

  let files: string[];
  try {
    files = await fs.promises.readdir(historyDir);
  } catch {
    return {runs, excluded};
  }

  for (const file of files.toSorted()) {
    if (!file.endsWith('.json') || ignored.has(path.resolve(historyDir, file))) {
      continue;
    }

    // Sequential read to keep memory usage low for large histories
    // eslint-disable-next-line no-await-in-loop
    const loaded = await loadRunRecord(path.join(historyDir, file));
    if ('run' in loaded) {
      runs.push(loaded.run);
    } else {
      excluded.push(loaded.excluded);
    }
  }

  return {runs: runs.toSorted((a, b) => a.startedAt - b.startedAt), excluded};
}
