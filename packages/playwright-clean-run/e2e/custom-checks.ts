import {
  type CleanRunCheck,
  type CleanRunTestOptions,
} from 'playwright-clean-run';

/**
 * Report every request to the old API, with the raw URL and the raw note its page sends along
 */
const deprecatedApi: CleanRunCheck = (context, report) => {
  context.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/v1/')) {
      report({url: request.url(), detail: request.headers()['x-note']});
    }
  });
};

/**
 * Report every console message about something deprecated, raw as well
 */
const deprecationLog: CleanRunCheck = (context, report) => {
  context.on('console', message => {
    if (message.text().startsWith('Deprecated:')) {
      report({message: message.text(), page: message.page()});
    }
  });
};

/**
 * Checks of the page `custom-checks`, for `use` of the config and `test.use()`
 */
export const customChecks: CleanRunTestOptions['cleanRunChecks'] = Object.fromEntries([
  ['app:deprecated-api', deprecatedApi],
  ['app:deprecation-log', deprecationLog],
]);
