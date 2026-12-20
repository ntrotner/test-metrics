import {
  JsonChunkPresenter,
} from './json-chunk';
import {
  JsonAggregatePresenter,
} from './json-aggregate';
import {
  ChartPresenter,
} from './chart';
import {
  TimelineDataPresenter,
} from './timeline-data';
import {
  ComparisonPresenter,
} from './comparison';
import {
  StatisticsPresenter,
} from './statistics';
import {
  MarkdownSummaryPresenter,
} from './markdown-summary';
import {
  WaterfallPresenter,
} from './waterfall';
import {
  OtlpPresenter,
} from './otlp';

export const nativePresenters = {
  jsonChunkPresenter: JsonChunkPresenter,
  jsonAggregatePresenter: JsonAggregatePresenter,
  chartPresenter: ChartPresenter,
  timelineDataPresenter: TimelineDataPresenter,
  comparisonPresenter: ComparisonPresenter,
  statisticsPresenter: StatisticsPresenter,
  markdownSummaryPresenter: MarkdownSummaryPresenter,
  waterfallPresenter: WaterfallPresenter,
  otlpPresenter: OtlpPresenter,
} as const;

export type * from './comparison/comparison.interfaces';
export type * from './statistics/statistics.interfaces';
export type * from './markdown-summary/markdown-summary.interfaces';
export type * from './waterfall/waterfall.interfaces';
export type * from './json-aggregate/json-aggregate.interfaces';
export type * from './otlp/otlp.interfaces';
export {
  classifyMetric,
  ignoredMetrics,
} from './comparison/comparison.consts';
