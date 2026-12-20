import {
  type NamedAggregate,
} from './budget.interfaces';

/**
 * Aggregates that are no percentile
 */
export const namedAggregates = {
  median: true,
  mean: true,
  min: true,
  max: true,
} satisfies Record<NamedAggregate, true>;
