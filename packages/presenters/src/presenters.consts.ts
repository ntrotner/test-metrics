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
  StateComparisonPresenter,
} from './state-comparison';
import {
  JunitPresenter,
} from './junit';
import {
  CsvPresenter,
} from './csv';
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
  stateComparisonPresenter: StateComparisonPresenter,
  junitPresenter: JunitPresenter,
  csvPresenter: CsvPresenter,
  otlpPresenter: OtlpPresenter,
} as const;
