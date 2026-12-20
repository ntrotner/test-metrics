import {
  readFile,
} from 'node:fs/promises';
import {
  setTimeout as delay,
} from 'node:timers/promises';
import {
  findBidiEndpoint,
} from '../../network/bidi-endpoint';
import {
  bidiLogPollInterval,
  bidiLogTimeout,
} from './bidi-log.consts';

/**
 * Text of the log, empty while Firefox has not created it yet
 *
 * @param logPath file Firefox writes its output to
 */
async function readLog(logPath: string): Promise<string> {
  try {
    return await readFile(logPath, 'utf8');
  } catch {
    // A missing or unreadable log is retried until the timeout, which names the file
    return '';
  }
}

/**
 * WebDriver BiDi endpoint read from the log file of a Firefox started by the user, polled until Firefox announces it
 *
 * @param logPath file Firefox writes its output to
 * @param timeout milliseconds to wait for the announcement before rejecting
 */
export async function readBidiEndpoint(logPath: string, timeout = bidiLogTimeout): Promise<string> {
  const deadline = Date.now() + timeout;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- each read waits for Firefox to write more of its log
    const endpoint = findBidiEndpoint(await readLog(logPath));
    if (endpoint !== undefined) {
      return endpoint;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error(`No WebDriver BiDi endpoint in ${logPath} after ${timeout} ms`);
    }

    // eslint-disable-next-line no-await-in-loop -- the next read has to wait for the poll interval
    await delay(Math.min(bidiLogPollInterval, remaining));
  }
}
