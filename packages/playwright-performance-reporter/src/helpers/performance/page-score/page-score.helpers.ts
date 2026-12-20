import {
  type Metric,
  type TargetMetric,
  performanceScore,
} from '@test-metrics/core';
import {
  type Options,
} from '@test-metrics/metrics-engine';

/**
 * Lighthouse-like performance score of every page, from the metrics of all observers of the page
 *
 * @param stopMetrics stop measurements of a test or step
 * @param scoring scoring option of the reporter, `false` scores nothing
 */
export function scorePages(stopMetrics: TargetMetric[], scoring: Options['scoring']): TargetMetric[] {
  if (scoring === false) {
    return [];
  }

  const pages = new Map<string, {target: TargetMetric; metrics: Metric}>();
  for (const targetMetric of stopMetrics) {
    if (targetMetric.type !== 'page' || !targetMetric.id) {
      continue;
    }

    const page = pages.get(targetMetric.id) ?? {target: targetMetric, metrics: {}};
    Object.assign(page.metrics, targetMetric.metric);
    pages.set(targetMetric.id, page);
  }

  return [...pages.values()].flatMap(({target, metrics}) => {
    const score = performanceScore(metrics, scoring?.device ?? 'desktop');
    if (!score) {
      return [];
    }

    const {metric, ...metadata} = target;
    return [{...metadata, metric: {performanceScore: score.score, performanceScoreMissing: score.missing.join(',')}}];
  });
}
