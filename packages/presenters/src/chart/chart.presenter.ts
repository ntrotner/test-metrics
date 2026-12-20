import path from 'node:path';
import {
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  TimelineDataPresenter,
} from '../timeline-data';
import {
  availableMetricsOf,
  computeMetricsSummary,
} from '../helpers/performance/metrics-summary';
import {
  type ArtifactLink,
} from './chart.interfaces';
import {
  renderArtifactsSection,
  renderChartHtml,
  renderMetricsComparisonSection,
} from './chart.template';

/**
 * Presenter that generates an HTML chart visualization using Chart.js
 */
export class ChartPresenter extends TimelineDataPresenter {
  /**
   * Files written by observers, e.g. traces, in order of arrival
   */
  private readonly artifacts: ArtifactLink[] = [];

  /**
   * Maps unique test ids to the name of the test
   */
  private readonly testNames = new Map<string, string>();

  /**
   * Collect the timeline data and the files written by observers
   *
   * @param content The result accumulator containing test performance data
   */
  public override async write(content: ResultAccumulator): Promise<boolean> {
    const status = await super.write(content);
    if (status) {
      this.collectArtifacts(content);
    }

    return status;
  }

  /**
   * Generate the HTML with Chart.js visualization
   */
  protected override generate(): string {
    const testNames = this.getUniqueTestNames();

    // Get available comparison metrics for the first test (default selection)
    const defaultTest = testNames[0] ?? '';
    const summary = computeMetricsSummary(this.timelineData, defaultTest);

    return renderChartHtml({
      inlineAssets: this.options.inlineAssets ?? true,
      testNames,
      uniqueMetrics: this.getUniqueMetrics(),
      // Serialize chart data for JavaScript consumption
      chartDataJson: JSON.stringify(this.toRelativeTimeline(this.timelineData).map(d => ({
        name: d.name,
        execution: d.execution,
        timestamp: d.timestamp,
        labels: d.labels,
        values: d.values,
      }))),
      // Serialize metrics summary for JavaScript consumption
      metricsSummaryJson: JSON.stringify([...summary.entries()].map(([key, value]) => ({
        name: key,
        ...value,
      }))),
      metricsComparisonSection: renderMetricsComparisonSection(availableMetricsOf(this.timelineData, defaultTest), summary),
      artifactsSection: renderArtifactsSection(this.artifactsByTest(), path.dirname(path.resolve(this.filePath ?? '.'))),
    });
  }

  /**
   * Remember files written by observers. Metrics ending with `File` hold the path of a file.
   *
   * @param content The result accumulator containing test performance data
   */
  private collectArtifacts(content: ResultAccumulator): void {
    for (const [caseId, steps] of Object.entries(content)) {
      for (const [stepId, testPerformance] of Object.entries(steps)) {
        if (stepId === 'TEST_CASE_PARENT') {
          this.testNames.set(caseId, testPerformance.name);
        }

        const targetMetrics = [...testPerformance.startMetrics, ...testPerformance.stopMetrics, ...testPerformance.samplingMetrics];
        const files = targetMetrics
          .flatMap(targetMetric => Object.entries(targetMetric?.metric ?? {}))
          .filter((entry): entry is [string, string] => entry[0].endsWith('File') && typeof entry[1] === 'string' && entry[1] !== '');
        for (const [metric, file] of files) {
          this.artifacts.push({
            caseId, step: testPerformance.name, metric, file,
          });
        }
      }
    }
  }

  /**
   * Files written by observers, grouped by the name of their test
   */
  private artifactsByTest(): Map<string, ArtifactLink[]> {
    const byTest = new Map<string, ArtifactLink[]>();
    for (const artifact of this.artifacts) {
      const testName = this.testNames.get(artifact.caseId) ?? artifact.caseId;
      byTest.set(testName, [...(byTest.get(testName) ?? []), artifact]);
    }

    return byTest;
  }

  /**
   * Extract all unique metric names from chart data
   */
  private getUniqueMetrics(): string[] {
    const metricSet = new Set<string>();
    for (const timeline of this.timelineData) {
      for (const label of timeline.labels) {
        metricSet.add(label);
      }
    }

    return [...metricSet].toSorted();
  }

  /**
   * Get all unique test names from chart data
   */
  private getUniqueTestNames(): string[] {
    const nameSet = new Set<string>();
    for (const timeline of this.timelineData) {
      nameSet.add(timeline.name);
    }

    return [...nameSet];
  }
}
