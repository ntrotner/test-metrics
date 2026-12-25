import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  consoleMessage,
  ContextFixture,
  webError,
} from './clean-run.collector.fixture';
import {
  CleanRunCollector,
} from './clean-run.collector';

/**
 * Collector that observes the context, which emits the events
 */
const collect = (events: Array<[string, unknown]>, baseURL?: string) => {
  const context = new ContextFixture();
  const collector = new CleanRunCollector(baseURL);
  collector.observeContext(context.context);
  for (const [name, event] of events) {
    context.emit(name, event);
  }

  return collector;
};

describe('CleanRunCollector', () => {
  it('should record the console errors and no other message', () => {
    const {entries} = collect([
      ['console', consoleMessage('broken')],
      ['console', consoleMessage('careful', {type: 'warning'})],
      ['console', consoleMessage('hello', {type: 'log'})],
    ]);

    expect(entries).toStrictEqual([{kind: 'console-error', text: 'broken'}]);
  });

  it('should skip the message of Chrome about a failed response, but not one of the page that reads the same', () => {
    const text = 'Failed to load resource: the server responded with a status of 404 (Not Found)';
    const {entries} = collect([
      ['console', consoleMessage(text, {argumentCount: 0})],
      ['console', consoleMessage(text)],
      ['console', consoleMessage('Refused to load', {argumentCount: 0})],
    ]);

    expect(entries.map(entry => entry.text)).toStrictEqual([text, 'Refused to load']);
  });

  it('should record uncaught errors without their stack', () => {
    const error = new TypeError('a is undefined');
    const {entries} = collect([['weberror', webError(error)]]);

    expect(entries).toStrictEqual([{kind: 'page-error', text: 'TypeError: a is undefined'}]);
  });

  it('should record what a page throws that is no error', () => {
    const nameless = new Error('thrown text');
    nameless.name = '';
    const {entries} = collect([['weberror', webError(nameless)], ['weberror', webError('plain')], ['weberror', webError(undefined)]]);

    expect(entries.map(entry => entry.text)).toStrictEqual(['thrown text', 'plain', 'undefined']);
  });

  it('should count pages, those that were open before included, and requests', () => {
    const context = new ContextFixture();
    context.openPages = ['first'];
    const collector = new CleanRunCollector(undefined);
    collector.observeContext(context.context);
    context.emit('page');
    context.emit('request');
    context.emit('request');
    context.emit('request');

    expect({pages: collector.pages, requests: collector.requests}).toStrictEqual({pages: 2, requests: 3});
  });

  it('should reduce the URLs of the base URL and of the page to their path', () => {
    const message = 'https://app.test/a https://base.test/b https://api.test/c';
    const {entries} = collect([['console', consoleMessage(message)], ['weberror', webError(message, 'about:blank')]], 'https://base.test/shop/');

    expect(entries.map(entry => entry.text)).toStrictEqual(['/a /b https://api.test/c', 'https://app.test/a /b https://api.test/c']);
  });

  it('should keep no raw value', () => {
    const collector = collect([
      ['console', consoleMessage('sent Bearer seededToken')],
      ['weberror', webError(new Error('at https://api.test/a?code=seededToken'))],
    ], 'https://ann:seededToken@base.test');

    expect(collector.entries).toHaveLength(2);
    expect(JSON.stringify(collector)).not.toContain('seededToken');
  });

  it('should keep a placeholder of a message that cannot be read, never what it says', () => {
    const unreadable = {
      toString() {
        throw new Error('seededToken');
      },
    };
    const {entries} = collect([['weberror', webError(unreadable)]], 'no url');

    expect(entries).toStrictEqual([{kind: 'page-error', text: '[unreadable message]'}]);
  });
});
