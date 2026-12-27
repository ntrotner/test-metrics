import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type OptInKind,
} from '../../helpers/performance/clean-run-entry';
import {
  consoleMessage,
  ContextFixture,
  PageFixture,
  requestOf,
  responseTo,
  webError,
} from './clean-run.collector.fixture';
import {
  CleanRunCollector,
} from './clean-run.collector';

/**
 * Collector that observes the context, which emits the events
 */
const collect = (events: Array<[string, unknown]>, baseURL?: string, extraKinds?: ReadonlySet<OptInKind>) => {
  const context = new ContextFixture();
  const collector = new CleanRunCollector(baseURL, extraKinds);
  collector.observeContext(context.context);
  for (const [name, event] of events) {
    context.emit(name, event);
  }

  return collector;
};

const unexpectedHost = new Set<OptInKind>(['unexpected-host']);

/**
 * Entry of a request to an origin that is not the one of the app
 */
const hostEntry = (origin: string) => ({kind: 'unexpected-host', text: origin, url: `${origin}/`});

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

  it('should record the masked warnings of the page if they are enabled, but not those Chrome prints itself', () => {
    const collector = collect([
      ['console', consoleMessage('sent Bearer seededToken', {type: 'warning'})],
      ['console', consoleMessage('[Violation] Added non-passive event listener', {type: 'warning', argumentCount: 0})],
      ['console', consoleMessage('hello', {type: 'log'})],
      ['console', consoleMessage('broken')],
    ], undefined, new Set<OptInKind>(['console-warning']));

    expect(collector.entries).toStrictEqual([{kind: 'console-warning', text: 'sent [masked]'}, {kind: 'console-error', text: 'broken'}]);
    expect(JSON.stringify(collector)).not.toContain('seededToken');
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
    context.openPages = [new PageFixture()];
    const collector = new CleanRunCollector(undefined);
    collector.observeContext(context.context);
    context.emit('page', new PageFixture());
    context.emit('request', requestOf('https://app.test/a'));
    context.emit('request', requestOf('https://app.test/b'));
    context.emit('request', requestOf('https://app.test/c'));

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

  it('should record a response from status 400 on with its method and masked URL', () => {
    const request = requestOf('https://app.test/items/42?code=seededToken', {method: 'POST'});
    const {entries} = collect([200, 304, 399, 400, 503].map(status => ['response', responseTo(request, status)]));

    expect(entries).toStrictEqual([
      {kind: 'http-error', text: 'POST /items/:id 400', url: '/items/:id'},
      {kind: 'http-error', text: 'POST /items/:id 503', url: '/items/:id'},
    ]);
  });

  it('should reduce the URL of the first navigation to its path, but not one of a frame or to another origin', () => {
    const blank = new PageFixture('about:blank');
    const missing = 'https://shop.test/missing';
    const requests = [
      requestOf(missing, {frame: blank.main, navigation: true}),
      requestOf(missing, {hasFrame: false, navigation: true}),
      requestOf(missing, {frame: blank.child, navigation: true}),
      requestOf(missing, {frame: blank.main}),
      requestOf(missing, {navigation: true}),
      requestOf(missing, {hasFrame: false}),
    ];
    const {entries} = collect(requests.map(request => ['response', responseTo(request, 404)]));

    expect(entries.map(entry => entry.url)).toStrictEqual(['/missing', '/missing', missing, missing, missing, missing]);
  });

  it('should record failed requests with their masked error, except those the page gave up', () => {
    const url = 'https://api.test/a?code=seededToken';
    const {entries} = collect([
      requestOf(url, {failure: 'net::ERR_CONNECTION_REFUSED'}),
      requestOf(url, {failure: 'net::ERR_ABORTED'}),
      requestOf(url, {failure: 'net::ERR_ABORTED_BY_PROXY', method: 'PUT'}),
      requestOf(url, {failure: 'Bearer seededToken'}),
      requestOf(url),
    ].map(request => ['requestfailed', request]));

    expect(entries.map(entry => entry.text)).toStrictEqual([
      'GET https://api.test/a net::ERR_CONNECTION_REFUSED',
      'PUT https://api.test/a net::ERR_ABORTED_BY_PROXY',
      'GET https://api.test/a [masked]',
      'GET https://api.test/a',
    ]);
  });

  it('should keep the name of every Chrome error, however long, but mask a text that only starts with one', () => {
    const url = 'https://api.test/a';
    const {entries} = collect([
      'net::ERR_HTTP2_PROTOCOL_ERROR',
      'net::ERR_HTTP2_SERVER_REFUSED_STREAM',
      'net::ERR_FAILED Bearer seededToken',
    ].map(failure => ['requestfailed', requestOf(url, {failure})]));

    expect(entries.map(entry => entry.text)).toStrictEqual([
      'GET https://api.test/a net::ERR_HTTP2_PROTOCOL_ERROR',
      'GET https://api.test/a net::ERR_HTTP2_SERVER_REFUSED_STREAM',
      'GET https://api.test/a net::ERR_FAILED [masked]',
    ]);
  });

  it('should record a GET that starts while the same one of its page waits for a response', () => {
    const page = new PageFixture();
    const url = 'https://app.test/items/42?code=seededToken';
    const get = (options = {}, address = url): [string, unknown] => ['request', requestOf(address, {frame: page.main, ...options})];
    const {entries} = collect([
      get(),
      get({type: 'xhr'}),
      get({frame: page.child}),
      get({method: 'POST'}),
      get({type: 'script'}),
      get({}, `${url}2`),
      get({frame: new PageFixture().main}),
      get({hasFrame: false}),
      get({hasFrame: false}),
    ]);

    expect(entries).toStrictEqual([
      {kind: 'duplicate-get', text: 'GET /items/:id', url: '/items/:id'},
      {kind: 'duplicate-get', text: 'GET /items/:id', url: '/items/:id'},
    ]);
  });

  it('should accept the same GET again after a response, even without its body, or a failure', () => {
    const {main} = new PageFixture();
    const url = 'https://app.test/api';
    const [first, second, third, fourth] = Array.from({length: 4}, () => requestOf(url, {frame: main, failure: 'net::ERR_ABORTED'}));
    const {entries} = collect([
      ['request', first],
      ['response', responseTo(first!)],
      ['request', second],
      ['requestfailed', second],
      ['request', third],
      ['requestfinished', third],
      ['request', fourth],
    ]);

    expect(entries).toStrictEqual([]);
  });

  it('should accept the target of a redirect to the same URL', () => {
    const {main} = new PageFixture();
    const redirected = requestOf('https://app.test/api', {frame: main});
    const {entries} = collect([
      ['request', redirected],
      ['response', responseTo(redirected, 302)],
      ['requestfinished', redirected],
      ['request', requestOf('https://app.test/api', {frame: main})],
    ]);

    expect(entries).toStrictEqual([]);
  });

  it('should forget the GETs of a document that was replaced, as Chrome does not end them on a change of origin', () => {
    const page = new PageFixture();
    const get = () => requestOf('https://app.test/api', {frame: page.main});
    const context = new ContextFixture();
    const collector = new CleanRunCollector(undefined);
    collector.observeContext(context.context);
    context.emit('page', page);
    context.emit('request', get());
    context.emit('response', responseTo(requestOf('https://other.test/', {frame: page.main, type: 'document', navigation: true})));
    // Sent while the old document unloads
    context.emit('request', get());
    page.emit('framenavigated', page.main);
    context.emit('request', get());
    // A change of the route in the same document
    page.emit('framenavigated', page.main);
    context.emit('request', get());

    expect(collector.entries).toHaveLength(2);
  });

  it('should forget the GETs of a frame that was removed', () => {
    const page = new PageFixture();
    const context = new ContextFixture();
    const collector = new CleanRunCollector(undefined);
    collector.observeContext(context.context);
    context.emit('request', requestOf('https://app.test/api', {frame: page.child}));
    page.childDetached = true;
    context.emit('request', requestOf('https://app.test/api', {frame: page.main}));

    expect(collector.entries).toStrictEqual([]);
  });

  it('should take back a duplicate of a GET the page gave up, which Chrome may report late', () => {
    const {main} = new PageFixture();
    const [first, second, third] = Array.from({length: 3}, () => requestOf('https://app.test/api', {frame: main, failure: 'net::ERR_ABORTED'}));
    const context = new ContextFixture();
    const collector = new CleanRunCollector(undefined);
    collector.observeContext(context.context);
    context.emit('request', first);
    context.emit('request', second);
    context.emit('request', third);
    context.emit('requestfailed', first);
    const whileSecondWaits = collector.entries.length;
    context.emit('requestfailed', second);

    expect({whileSecondWaits, entries: collector.entries}).toStrictEqual({whileSecondWaits: 1, entries: []});
  });

  it('should keep a duplicate that is aborted after a response or by a navigation', () => {
    const answered = new PageFixture();
    const left = new PageFixture();
    const get = (page: PageFixture) => requestOf('https://app.test/api', {frame: page.main, failure: 'net::ERR_ABORTED'});
    const [first, second, third, fourth] = [get(answered), get(answered), get(left), get(left)];
    const {entries} = collect([
      ['request', first],
      ['request', second],
      ['response', responseTo(first)],
      ['requestfailed', first],
      ['request', third],
      ['request', fourth],
      ['response', responseTo(requestOf('https://app.test/', {frame: left.main, type: 'document', navigation: true}))],
      ['requestfailed', third],
    ]);

    expect(entries).toHaveLength(2);
  });

  it('should take back a duplicate after a navigation that became a download, which leaves the document', () => {
    const {main} = new PageFixture();
    const download = requestOf('https://app.test/report.pdf', {
      frame: main, type: 'document', navigation: true, failure: 'net::ERR_ABORTED',
    });
    const [first, second] = Array.from({length: 2}, () => requestOf('https://app.test/api', {frame: main, failure: 'net::ERR_ABORTED'}));
    const {entries} = collect([
      ['response', responseTo(download)],
      ['requestfailed', download],
      ['request', first],
      ['request', second],
      ['requestfailed', first],
    ]);

    expect(entries).toStrictEqual([]);
  });

  it('should record no unexpected host by default', () => {
    const {entries} = collect([['request', requestOf('https://ads.test/pixel')]], 'https://base.test');

    expect(entries).toStrictEqual([]);
  });

  it('should record the masked origin of every request to another host than the base URL, once per origin', () => {
    const collector = collect([
      'https://base.test/cart', 'https://ads.test/pixel?code=seededToken', 'https://ads.test/other', 'https://ann:seededToken@3f2a1b9c4d.cdn.test:8443/a',
    ].map(url => ['request', requestOf(url)]), 'https://base.test/shop/', unexpectedHost);

    expect(collector.entries).toStrictEqual([hostEntry('https://ads.test'), hostEntry('https://:id.cdn.test:8443')]);
    expect(JSON.stringify(collector)).not.toContain('seededToken');
  });

  it('should skip requests that go to no host', () => {
    const urls = ['data:text/plain,a', 'blob:https://ads.test/0b8f4c1e-93d2-4f5a-8c77-1d2e3f4a5b6c', 'file:///home/a.html', 'about:blank', 'no url'];
    const {entries} = collect(urls.map(url => ['request', requestOf(url)]), undefined, unexpectedHost);

    expect(entries).toStrictEqual([]);
  });

  it('should record every requested origin if no page has one', () => {
    const {entries} = collect([
      ['page', new PageFixture('about:blank')],
      ['request', requestOf('https://ads.test/a', {hasFrame: false})],
      ['request', requestOf('http://cdn.test/a')],
    ], undefined, unexpectedHost);

    expect(entries).toStrictEqual([hostEntry('https://ads.test'), hostEntry('http://cdn.test')]);
  });

  it('should take every document of a main frame for the app, also one requested before it loads or left since', () => {
    const page = new PageFixture('about:blank');
    const context = new ContextFixture();
    context.openPages = [page];
    const collector = new CleanRunCollector(undefined, unexpectedHost);
    collector.observeContext(context.context);
    const urls = ['https://app.test/', 'https://login.test/'];
    for (const url of urls) {
      context.emit('request', requestOf(url, {frame: page.main, navigation: true}));
    }

    const beforeCommit = collector.entries;
    for (const url of urls) {
      page.address = url;
      page.emit('framenavigated', page.main);
    }

    expect({beforeCommit, entries: collector.entries}).toStrictEqual({beforeCommit: [hostEntry('https://app.test'), hostEntry('https://login.test')], entries: []});
  });

  it('should take a popup that has its document already for the app', () => {
    const {entries} = collect([
      ['request', requestOf('https://pay.test/', {hasFrame: false, navigation: true})],
      ['page', new PageFixture('https://pay.test/')],
    ], 'https://base.test', unexpectedHost);

    expect(entries).toStrictEqual([]);
  });

  it('should record the origins of iframes and of redirects, which are not the app', () => {
    const page = new PageFixture();
    const context = new ContextFixture();
    const collector = new CleanRunCollector(undefined, unexpectedHost);
    collector.observeContext(context.context);
    context.emit('page', page);
    context.emit('request', requestOf('https://frame.test/', {frame: page.child, navigation: true}));
    page.childAddress = 'https://frame.test/';
    page.emit('framenavigated', page.child);
    context.emit('request', requestOf('https://hop.test/', {frame: page.main, navigation: true}));
    page.emit('framenavigated', page.main);

    expect(collector.entries).toStrictEqual([hostEntry('https://frame.test'), hostEntry('https://hop.test')]);
  });

  it('should leave the entries of the other kinds as they are and return the same ones on every read', () => {
    const page = new PageFixture('https://login.test/');
    const context = new ContextFixture();
    const collector = new CleanRunCollector(undefined, unexpectedHost);
    collector.observeContext(context.context);
    context.emit('page', page);
    page.address = 'https://app.test/';
    page.emit('framenavigated', page.main);
    context.emit('request', requestOf('https://login.test/a', {frame: page.main}));
    context.emit('request', requestOf('https://ads.test/a', {frame: page.main}));
    context.emit('response', responseTo(requestOf('https://login.test/a', {frame: page.main}), 404));
    const first = collector.entries;

    expect(first).toStrictEqual([
      {kind: 'http-error', text: 'GET https://login.test/a 404', url: 'https://login.test/a'},
      hostEntry('https://ads.test'),
    ]);
    expect(collector.entries).toStrictEqual(first);
  });
});
