/**
 * The error a promise rejects with, or undefined if it resolves, so a spec can compare the whole error with its cause
 *
 * @param promise promise of the command under test
 */
export const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }

  return undefined;
};

/**
 * Stands in for Debugger.getScriptSource: the script with id 5 is gone, as if the page had dropped it, every other one
 * has 100 characters
 *
 * @param request parameters of the command
 * @param request.scriptId id of the script in V8
 */
export const sourceOrMissing = async ({scriptId}: {scriptId: string}): Promise<{scriptSource: string}> => {
  if (scriptId === '5') {
    throw new Error('No script for id: 5');
  }

  return {scriptSource: 'x'.repeat(100)};
};
