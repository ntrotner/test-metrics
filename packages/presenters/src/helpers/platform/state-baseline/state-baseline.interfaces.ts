import {
  type StateSnapshot,
} from '../../performance/diff-state/diff-state.interfaces';

/**
 * Committed baseline of the application state, entry key (`<test name> :: <step name>`) to its flattened state
 */
export type StateBaseline = {
  version: 1;
  entries: Record<string, StateSnapshot>;
};

/**
 * Outcome of reading a baseline: only a file that does not exist is missing, any other failure is invalid
 */
export type StateBaselineReadResult =
  | {status: 'missing'}
  | {status: 'invalid'; reason: string}
  | {status: 'ok'; baseline: StateBaseline};

/**
 * Error of a file system call with its code, e.g. `ENOENT`
 */
export type FileSystemError = Error & {code: string};
