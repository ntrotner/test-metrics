import {
  runRecordVersion,
} from '../../../comparison/comparison.consts';
import {
  type RunRecord,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';

/**
 * Compact record of a run, as written into the history
 *
 * @param run summary of the run
 */
export function toRunRecord(run: RunSummary): RunRecord {
  return {version: runRecordVersion, ...run};
}
