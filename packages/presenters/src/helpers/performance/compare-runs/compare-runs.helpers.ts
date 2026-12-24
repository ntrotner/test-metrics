import {
  type SignatureMetric,
  entityDurationMetric,
  median,
  metricUnit,
  signatureMetrics,
} from '@test-metrics/core';
import {
  higherIsBetterMetrics,
} from '../../../comparison/comparison.consts';
import {
  type ComparisonEntity,
  type ComparisonStatus,
  type MetricComparison,
  type MetricKind,
  type RunSummary,
  type SignatureComparison,
  type StepComparison,
  type StepStatus,
} from '../../../comparison/comparison.interfaces';
import {
  diffSignature,
  emptySignatureDiff,
  pickSignature,
} from '../signature-diff';
import {
  type ComparisonContext,
  type ComparisonSettings,
  type ComparedMetric,
} from './compare-runs.interfaces';
import {
  madToStandardDeviation,
} from './compare-runs.consts';

/**
 * Median absolute deviation scaled to be comparable with the standard deviation
 *
 * @param values list of numbers
 */
export function scaledMedianAbsoluteDeviation(values: number[]): number {
  const center = median(values);
  return madToStandardDeviation * median(values.map(value => Math.abs(value - center)));
}

/**
 * Human readable name of a test or step
 *
 * @param entity test or step
 */
function describeEntity(entity: ComparisonEntity): string {
  if (entity.kind === 'test') {
    return entity.testName;
  }

  const occurrence = entity.occurrence !== undefined && entity.occurrence > 0 ? ` #${entity.occurrence + 1}` : '';
  return `${entity.testName} > ${entity.stepName ?? ''}${occurrence}`;
}

/**
 * Decide the verdict of a change.
 * Once enough baseline runs exist, a change within the noise of the baseline is never reported.
 *
 * @param change difference between current value and baseline
 * @param settings thresholds
 */
function decideStatus(
  change: {absoluteChange: number; relativeChange: number | undefined; zScore: number | undefined; baselineRuns: number},
  settings: ComparisonSettings,
): ComparisonStatus {
  if (change.absoluteChange === 0) {
    return 'unchanged';
  }

  if (change.baselineRuns >= settings.minBaselineRuns && change.zScore !== undefined && Math.abs(change.zScore) < settings.zScoreThreshold) {
    return 'noisy';
  }

  if (change.relativeChange !== undefined && Math.abs(change.relativeChange) < settings.relativeThreshold) {
    return 'unchanged';
  }

  return change.absoluteChange > 0 ? 'increased' : 'decreased';
}

/**
 * Median of the values, undefined without values
 *
 * @param values measured values
 */
function medianOf(values: number[]): number | undefined {
  return values.length > 0 ? median(values) : undefined;
}

/**
 * Compare a single metric of an entity against the baseline
 */
function compareMetric(
  entity: ComparisonEntity,
  {metric, kind}: ComparedMetric,
  {recent, baseline, settings}: ComparisonContext,
): MetricComparison {
  const valueOf = (run: RunSummary, field: 'value' | 'rate') => run.entities[entity.key]?.metrics[metric]?.[field];
  const valuesOf = (runs: RunSummary[], field: 'value' | 'rate') => runs.map(run => valueOf(run, field)).filter(value => value !== undefined);
  const recentValues = valuesOf(recent, 'value');
  const baselineValues = valuesOf(baseline, 'value');
  const current = medianOf(recentValues);

  const comparison: MetricComparison = {
    entityKey: entity.key,
    entityName: describeEntity(entity),
    metric,
    kind,
    unit: metricUnit(metric),
    status: 'unchanged',
    current,
    currentRate: medianOf(valuesOf(recent, 'rate')),
    recentRuns: recentValues.length,
    baselineRuns: baselineValues.length,
    series: [...baseline, ...recent].map(run => ({runId: run.id, value: valueOf(run, 'value')})),
  };

  if (current === undefined) {
    comparison.status = 'missing';
    comparison.baselineMedian = medianOf(baselineValues);
    return comparison;
  }

  if (baselineValues.length === 0) {
    comparison.status = 'new';
    return comparison;
  }

  const baselineMedian = median(baselineValues);
  const spread = scaledMedianAbsoluteDeviation(baselineValues);
  const absoluteChange = current - baselineMedian;
  const relativeChange = baselineMedian === 0 ? undefined : absoluteChange / Math.abs(baselineMedian);
  const zScore = spread > 0 ? absoluteChange / spread : undefined;

  Object.assign(comparison, {
    baselineMedian,
    baselineSpread: spread,
    absoluteChange,
    relativeChange,
    zScore,
    baselineRateMedian: medianOf(valuesOf(baseline, 'rate')),
    status: decideStatus({
      absoluteChange, relativeChange, zScore, baselineRuns: baselineValues.length,
    }, settings),
  });

  return comparison;
}

/**
 * Collect all entities that are part of the comparison
 *
 * @param runs runs to compare
 */
export function collectEntities(runs: RunSummary[]): ComparisonEntity[] {
  const entities = new Map<string, ComparisonEntity>();
  for (const run of runs) {
    for (const {duration, metrics, snapshots, ...entity} of Object.values(run.entities)) {
      entities.set(entity.key, entity);
    }
  }

  return [...entities.values()].toSorted((a, b) => a.testName.localeCompare(b.testName) || a.testId.localeCompare(b.testId) || a.order - b.order);
}

/**
 * Split the runs into the recent runs, which are compared, and the baseline before them.
 * With a short history the recent runs shrink first, so the baseline keeps enough runs to estimate the noise.
 *
 * @param history previous runs, oldest first
 * @param latest current run
 * @param settings amount of runs per group
 */
export function splitRuns(
  history: RunSummary[],
  latest: RunSummary,
  settings: {recentRuns: number; baselineWindow: number; minBaselineRuns: number},
): {recent: RunSummary[]; baseline: RunSummary[]} {
  const recentCount = Math.max(1, Math.min(settings.recentRuns, history.length + 1 - settings.minBaselineRuns));
  const earlier = history.slice(0, history.length - (recentCount - 1));

  return {
    recent: [...history.slice(earlier.length), latest],
    baseline: earlier.slice(-settings.baselineWindow),
  };
}

/**
 * Kind of every metric an entity has in any of the runs
 *
 * @param runs runs to look into
 * @param entityKey stable key of the test or step across runs
 */
function metricKindsOf(runs: RunSummary[], entityKey: string): Map<string, MetricKind> {
  const metrics = new Map<string, MetricKind>();
  for (const run of runs) {
    for (const [metric, summary] of Object.entries(run.entities[entityKey]?.metrics ?? {})) {
      metrics.set(metric, summary.kind);
    }
  }

  return metrics;
}

/**
 * Compare every metric of every entity of the recent runs against the baseline
 *
 * @param recent recent runs, oldest first and the current run last
 * @param baseline runs before the recent runs, oldest first
 * @param settings thresholds
 */
export function compareRuns(recent: RunSummary[], baseline: RunSummary[], settings: ComparisonSettings): MetricComparison[] {
  const comparisons: MetricComparison[] = [];
  const context: ComparisonContext = {recent, baseline, settings};
  const current = recent.at(-1);
  if (!current) {
    return comparisons;
  }

  for (const entity of collectEntities([...baseline, ...recent])) {
    // Entity that vanished from the current run is reported once instead of for every metric
    if (current.entities[entity.key] === undefined) {
      comparisons.push(compareMetric(entity, {metric: entityDurationMetric, kind: 'cumulative'}, context));
      continue;
    }

    for (const [metric, kind] of metricKindsOf([...baseline, ...recent], entity.key)) {
      if (metric === entityDurationMetric || !settings.comparedMetrics || settings.comparedMetrics.includes(metric)) {
        comparisons.push(compareMetric(entity, {metric, kind}, context));
      }
    }
  }

  return comparisons;
}

/**
 * Compare one signature metric of an entity, undefined if no run has it. A changed sequence names the files of its
 * entries, which are not read here.
 *
 * @param entity test or step
 * @param signature name of the signature metric, and the names of its digest and file metrics
 * @param runs recent runs and baseline, oldest first
 */
function compareSignature(
  entity: ComparisonEntity,
  [metricName, metric]: [string, SignatureMetric],
  {recent, baseline}: Pick<ComparisonContext, 'recent' | 'baseline'>,
): SignatureComparison | undefined {
  const pickFrom = (runs: RunSummary[]) => pickSignature(runs.map(run => run.entities[entity.key]?.signatures), metricName, metric);
  const recentSignature = pickFrom(recent);
  const baselineSignature = pickFrom(baseline);
  const reference = {entityKey: entity.key, entityName: describeEntity(entity), metric: metricName};
  if (recentSignature === undefined && baselineSignature === undefined) {
    return undefined;
  }

  if (recentSignature === undefined || baselineSignature === undefined) {
    return {...reference, status: recentSignature === undefined ? 'missing' : 'new', ...emptySignatureDiff};
  }

  const diff = diffSignature(baselineSignature, recentSignature, metric);
  const changed = diff.changes.length > 0;
  return {
    ...reference,
    status: changed ? 'changed' : 'unchanged',
    ...diff,
    ...(changed && baselineSignature.file !== undefined ? {baselineFile: baselineSignature.file} : {}),
    ...(changed && recentSignature.file !== undefined ? {recentFile: recentSignature.file} : {}),
  };
}

/**
 * Compare the signature metrics, e.g. the dispatched store actions or the event log, of every entity of the current run against the baseline.
 * The verdicts are informational and never change the status of a test or step.
 *
 * @param recent recent runs, oldest first and the current run last
 * @param baseline runs before the recent runs, oldest first
 * @param settings `comparedMetrics` limits the compared signature metrics
 */
export function compareSignatures(recent: RunSummary[], baseline: RunSummary[], settings: ComparisonSettings): SignatureComparison[] {
  const current = recent.at(-1);
  const compared = [...signatureMetrics].filter(([metricName]) => !settings.comparedMetrics || settings.comparedMetrics.includes(metricName));
  return collectEntities([...baseline, ...recent])
    // An entity that vanished from the current run is reported once by its duration
    .filter(entity => current?.entities[entity.key] !== undefined)
    .flatMap(entity => compared.map(signature => compareSignature(entity, signature, {recent, baseline})))
    .filter(comparison => comparison !== undefined);
}

/**
 * Size of a change regardless of its direction, the largest without a relative change
 *
 * @param comparison comparison of a metric
 */
function severityOf(comparison: MetricComparison): number {
  return Math.abs(comparison.relativeChange ?? Number.MAX_VALUE);
}

const statusOrder: ComparisonStatus[] = ['increased', 'decreased', 'missing', 'new', 'unchanged', 'noisy'];

/**
 * Significant comparisons sorted by status and severity
 *
 * @param comparisons all comparisons
 */
function selectChanges(comparisons: MetricComparison[]): MetricComparison[] {
  return comparisons
    .filter(comparison => comparison.status !== 'unchanged' && comparison.status !== 'noisy')
    .toSorted((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status) || severityOf(b) - severityOf(a));
}

/**
 * Verdict of a test or step based on its changes
 *
 * @param comparisons comparisons of the test or step
 */
function stepStatusOf(comparisons: MetricComparison[]): StepStatus {
  const duration = comparisons.find(comparison => comparison.metric === entityDurationMetric);
  if (duration?.status === 'missing' || duration?.status === 'new') {
    return duration.status;
  }

  const statuses = new Set(comparisons.map(comparison => comparison.status));
  statuses.delete('unchanged');
  if (statuses.size === 1 && statuses.has('noisy')) {
    return 'noisy';
  }

  // For most metrics more is worse, e.g. durations, for some it's better, e.g. a score
  const worse = comparisons.some(comparison => comparison.status === (higherIsBetterMetrics.has(comparison.metric) ? 'decreased' : 'increased'));
  const better = comparisons.some(comparison => comparison.status === (higherIsBetterMetrics.has(comparison.metric) ? 'increased' : 'decreased'));
  if (worse && better) {
    return 'mixed';
  }

  if (worse) {
    return 'regressed';
  }

  return better ? 'improved' : 'unchanged';
}

/**
 * Group the comparisons by test and step in order of execution
 *
 * @param entities tests and steps in order of execution
 * @param comparisons all comparisons
 * @param signatures verdicts of the signature metrics, which never change the status of a step
 */
export function buildStepComparisons(entities: ComparisonEntity[], comparisons: MetricComparison[], signatures: SignatureComparison[] = []): StepComparison[] {
  const byEntity = new Map<string, MetricComparison[]>();
  for (const comparison of comparisons) {
    const entityComparisons = byEntity.get(comparison.entityKey) ?? [];
    entityComparisons.push(comparison);
    byEntity.set(comparison.entityKey, entityComparisons);
  }

  return entities.map(entity => {
    const entityComparisons = byEntity.get(entity.key) ?? [];
    const duration = entityComparisons.find(comparison => comparison.metric === entityDurationMetric);

    return {
      ...entity,
      name: describeEntity(entity),
      status: stepStatusOf(entityComparisons),
      duration: {
        status: duration?.status ?? 'missing',
        current: duration?.current,
        baselineMedian: duration?.baselineMedian,
        absoluteChange: duration?.absoluteChange,
        relativeChange: duration?.relativeChange,
      },
      changes: selectChanges(entityComparisons).map(({entityKey, entityName, ...change}) => change),
      signatureChanges: signatures
        .filter(signature => signature.entityKey === entity.key && signature.status !== 'unchanged')
        .map(({entityKey, entityName, ...signature}) => signature),
    };
  });
}
