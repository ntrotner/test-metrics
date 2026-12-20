import path from 'node:path';
import {
  bytesPerKibibyte,
  bytesPerMebibyte,
} from '@test-metrics/core';
import {
  chartJsScriptTag,
  reportContentSecurityPolicy,
} from '../helpers/platform/html-assets';
import {
  escapeHtml,
} from '../helpers/platform/escape-html';
import {
  type MetricSummary,
} from '../helpers/performance/metrics-summary';
import {
  type ArtifactLink,
  type ChartPage,
} from './chart.interfaces';

/**
 * Format metric value with appropriate units
 *
 * @param name The metric name
 * @param value The metric value
 * @returns Formatted string with units
 */
function formatSummaryValue(name: string, value: number): string {
  if (name.includes('Heap') || name.includes('Size')) {
    if (value > bytesPerMebibyte) {
      return `${(value / bytesPerMebibyte).toFixed(2)} MB`;
    }

    return `${(value / bytesPerKibibyte).toFixed(2)} KB`;
  }

  if (name.includes('Duration') || name.includes('Time')) {
    return `${value.toFixed(2)} ms`;
  }

  return value.toFixed(2);
}

/**
 * Generate HTML for metrics comparison section
 *
 * @param availableMetrics metrics of the test, sorted by name
 * @param summary summary statistics of the metrics of the test
 * @returns HTML string for the metrics comparison grid
 */
export function renderMetricsComparisonSection(availableMetrics: string[], summary: Map<string, MetricSummary>): string {
  if (availableMetrics.length === 0 || summary.size === 0) {
    return '';
  }

  const metricCards: string[] = [];

  for (const metric of availableMetrics) {
    const stats = summary.get(metric);
    if (!stats) {
      continue;
    }

    const formattedMin = formatSummaryValue(metric, stats.min);
    const formattedMax = formatSummaryValue(metric, stats.max);
    const formattedAvg = formatSummaryValue(metric, stats.avg);

    metricCards.push(`
        <div class="metric-card">
          <h3>${escapeHtml(metric)}</h3>
          <div class="metric-value">${formattedAvg}</div>
          <div class="metric-label">Average</div>
          <div class="metric-stats">
            <div class="metric-min">Min: ${formattedMin}</div>
            <div class="metric-max">Max: ${formattedMax}</div>
          </div>
          <div class="metric-count">Data Points: ${stats.count}</div>
        </div>
      `);
  }

  return `
  <div class="metrics-comparison-section">
    <h2>Metrics Summary</h2>
    <div id="metricsComparisonGrid" class="metrics-comparison-grid">
      ${metricCards.join('\n')}
    </div>
  </div>
`;
}

/**
 * Generate HTML with links to the files written by observers, grouped by test
 *
 * @param byTest files written by observers per test name
 * @param reportDir directory of the report, the links are relative to it
 * @returns HTML string, empty if no files were written
 */
export function renderArtifactsSection(byTest: Map<string, ArtifactLink[]>, reportDir: string): string {
  if (byTest.size === 0) {
    return '';
  }

  const groups = [...byTest.entries()].map(([testName, artifacts]) => {
    const links = artifacts.map(artifact => {
      const href = path.relative(reportDir, path.resolve(artifact.file)).split(path.sep).join('/');
      return `<li>${escapeHtml(artifact.step)}: <a href="${escapeHtml(href)}">${escapeHtml(path.basename(artifact.file))}</a> (${escapeHtml(artifact.metric)})</li>`;
    });

    return `<h3>${escapeHtml(testName)}</h3>
    <ul>
      ${links.join('\n      ')}
    </ul>`;
  });

  return `<div class="artifacts-section">
    <h2>Artifacts</h2>
    <p class="artifacts-hint">Traces can be loaded in Chrome DevTools: Performance panel, "Load profile".</p>
    ${groups.join('\n    ')}
  </div>`;
}

/**
 * Generate the HTML page with the Chart.js visualization
 *
 * @param page data and sections of the page
 */
export function renderChartHtml(page: ChartPage): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Performance Report Chart</title>
  ${reportContentSecurityPolicy(page.inlineAssets)}
  ${chartJsScriptTag(page.inlineAssets)}
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
      margin: 20px;
      background-color: #f5f5f5;
    }
    .control-panel {
      background: white;
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 20px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
    }
    .control-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .control-panel label {
      font-weight: 600;
    }
    .control-panel select {
      padding: 8px 12px;
      border-radius: 4px;
      border: 1px solid #ccc;
      font-size: 14px;
      min-width: 200px;
    }
    .chart-container {
      background: white;
      border-radius: 8px;
      padding: 20px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    h1 {
      color: #333;
      margin-bottom: 20px;
    }
    #performanceChart {
      max-height: 500px;
    }
    .metrics-comparison-section {
      background: white;
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 20px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    .metrics-comparison-section h2 {
      margin: 0 0 15px 0;
      font-size: 18px;
      color: #333;
    }
    .metrics-comparison-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 15px;
    }
    .metric-card {
      background: #f8f9fa;
      border-radius: 8px;
      padding: 15px;
      border: 1px solid #e9ecef;
    }
    .metric-card h3 {
      margin: 0 0 10px 0;
      font-size: 14px;
      color: #666;
      font-weight: 600;
    }
    .metric-value {
      font-size: 24px;
      font-weight: bold;
      color: #333;
      margin-bottom: 5px;
    }
    .metric-label {
      font-size: 12px;
      color: #888;
      margin-bottom: 10px;
    }
    .metric-stats {
      border-top: 1px solid #dee2e6;
      padding-top: 10px;
      font-size: 12px;
    }
    .metric-min {
      color: #28a745;
      margin-bottom: 3px;
    }
    .metric-max {
      color: #dc3545;
    }
    .artifacts-section {
      background: white;
      border-radius: 8px;
      padding: 20px;
      margin-top: 20px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    .artifacts-section h2 {
      margin: 0 0 5px 0;
      font-size: 18px;
      color: #333;
    }
    .artifacts-section h3 {
      font-size: 14px;
      color: #666;
    }
    .artifacts-hint {
      font-size: 12px;
      color: #888;
    }
    .metric-count {
      font-size: 11px;
      color: #adb5bd;
      margin-top: 10px;
      text-align: right;
    }
  </style>
</head>
<body>
  <h1>Performance Report</h1>

  ${page.metricsComparisonSection}

  <div class="control-panel">
    <div class="control-group">
      <label for="testSelect">Test:</label>
      <select id="testSelect">
        ${page.testNames.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('\n        ')}
      </select>
    </div>

    <div class="control-group">
      <label for="metricSelect">Metric:</label>
      <select id="metricSelect">
        ${page.uniqueMetrics.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('\n        ')}
      </select>
    </div>
  </div>

  <div class="chart-container">
    <canvas id="performanceChart" width="900" height="500"></canvas>
  </div>

  ${page.artifactsSection}

  <script>
    const chartData = ${page.chartDataJson};
    const metricsSummaryData = ${page.metricsSummaryJson};
    let chart = null;

    function escapeHtml(text) {
      return String(text)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
    }

    function formatMetricValue(name, value) {
      if (name.includes('Heap') || name.includes('Size')) {
        if (value > 1048576) {
          return (value / 1048576).toFixed(2) + ' MB';
        }
        return (value / 1024).toFixed(2) + ' KB';
      }
      if (name.includes('Duration') || name.includes('Time')) {
        return value.toFixed(2) + ' ms';
      }
      return value.toFixed(2);
    }

    function computeMetricsSummaryForTest(testName) {
      const testPoints = chartData
        .filter(p => p.name === testName)
        .sort((a, b) => a.timestamp - b.timestamp);
      
      if (testPoints.length === 0) {
        return new Map();
      }

      const allComparisonMetrics = metricsSummaryData.map(summaryData => summaryData.name);
      const summary = new Map();

      for (const metric of allComparisonMetrics) {
        const values = [];
        for (const point of testPoints) {
          const idx = point.labels.indexOf(metric);
          if (idx !== -1) {
            values.push(point.values[idx]);
          }
        }

        if (values.length === 0) {
          continue;
        }

        const min = Math.min(...values);
        const max = Math.max(...values);
        const avg = values.reduce((s, v) => s + v, 0) / values.length;

        summary.set(metric, { min, max, avg, count: values.length });
      }

      return summary;
    }

    function renderMetricsComparison(metricsSummary) {
      const grid = document.getElementById('metricsComparisonGrid');
      if (!grid) {
        return;
      }

      let html = '';
      for (const [metric, stats] of metricsSummary.entries()) {
        const formattedMin = formatMetricValue(metric, stats.min);
        const formattedMax = formatMetricValue(metric, stats.max);
        const formattedAvg = formatMetricValue(metric, stats.avg);

        html += \`
          <div class="metric-card">
            <h3>\${escapeHtml(metric)}</h3>
            <div class="metric-value">\${formattedAvg}</div>
            <div class="metric-label">Average</div>
            <div class="metric-stats">
              <div class="metric-min">Min: \${formattedMin}</div>
              <div class="metric-max">Max: \${formattedMax}</div>
            </div>
            <div class="metric-count">Data Points: \${stats.count}</div>
          </div>
        \`;
      }

      grid.innerHTML = html;
    }

    function updateMetricsComparison(testName, metricName) {
      // The metrics comparison shows all available metrics for the test,
      // but we could filter by the selected metric if needed
      const summary = computeMetricsSummaryForTest(testName);
      renderMetricsComparison(summary);
    }

    const executionColors = [
      {border: 'rgba(54, 162, 235, 1)', background: 'rgba(54, 162, 235, 0.6)'},
      {border: 'rgba(255, 99, 132, 1)', background: 'rgba(255, 99, 132, 0.6)'},
      {border: 'rgba(75, 192, 192, 1)', background: 'rgba(75, 192, 192, 0.6)'},
      {border: 'rgba(153, 102, 255, 1)', background: 'rgba(153, 102, 255, 0.6)'},
      {border: 'rgba(255, 159, 64, 1)', background: 'rgba(255, 159, 64, 0.6)'},
      {border: 'rgba(201, 203, 207, 1)', background: 'rgba(201, 203, 207, 0.6)'}
    ];

    function getChartData(testName, metricName) {
      // One line per execution: repeats of a test must not collapse into one aggregated timeline
      const byExecution = new Map();
      for (const point of chartData) {
        if (point.name !== testName || !point.labels.includes(metricName)) {
          continue;
        }

        const metricIndex = point.labels.indexOf(metricName);
        const points = byExecution.get(point.execution) || [];
        points.push({x: point.timestamp, y: point.values[metricIndex]});
        byExecution.set(point.execution, points);
      }

      const datasets = [];
      let index = 0;
      for (const points of byExecution.values()) {
        points.sort((a, b) => a.x - b.x);
        const color = executionColors[index % executionColors.length];
        datasets.push({
          label: byExecution.size > 1 ? 'Execution ' + (index + 1) : metricName,
          data: points,
          backgroundColor: color.background,
          borderColor: color.border,
          borderWidth: 2,
          tension: 0.3,
          fill: false
        });
        index++;
      }

      return {datasets: datasets};
    }

    function createChart(testName, metricName) {
      const data = getChartData(testName, metricName);

      if (chart) {
        chart.destroy();
      }

      const ctx = document.getElementById('performanceChart').getContext('2d');
      chart = new Chart(ctx, {
        type: 'line',
        data: data,
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            mode: 'nearest',
            intersect: false
          },
          plugins: {
            legend: {
              position: 'top'
            },
            title: {
              display: true,
              text: testName + ' - ' + metricName
            }
          },
          scales: {
            x: {
              type: 'linear',
              display: true,
              title: {
                display: true,
                text: 'Time since the start of the execution'
              },
              ticks: {
                callback: function(value) {
                  return value + ' ms';
                }
              }
            },
            y: {
              display: true,
              title: {
                display: true,
                text: metricName
              }
            }
          }
        }
      });
    }

    const testSelect = document.getElementById('testSelect');
    const metricSelect = document.getElementById('metricSelect');

    // Initialize
    createChart(testSelect.value, metricSelect.value);

    // Update when test selection changes
    testSelect.addEventListener('change', function() {
      createChart(this.value, metricSelect.value);
      updateMetricsComparison(this.value, metricSelect.value);
    });

    // Update when metric selection changes
    metricSelect.addEventListener('change', function() {
      createChart(testSelect.value, this.value);
      updateMetricsComparison(testSelect.value, this.value);
    });

    // Initial metrics comparison render
    updateMetricsComparison(testSelect.value, metricSelect.value);
  </script>
</body>
</html>`;
}
