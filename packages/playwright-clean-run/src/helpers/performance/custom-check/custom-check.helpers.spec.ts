import process from 'node:process';
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  ContextFixture,
  PageFixture,
} from '../../../collectors/clean-run/clean-run.collector.fixture';
import {
  customEntry,
  parseCustomChecks,
  runCustomCheck,
} from '.';

const kind = 'shop:price';
const appOrigins = ['https://app.test'];

/**
 * Entry of a finding on a page of the app
 */
const entryOf = (finding: unknown) => customEntry('shop:price', finding, () => appOrigins);

/**
 * What a check may return that is no promise of its own, with a property `then`
 */
// oxlint-disable-next-line unicorn/no-thenable -- a promise of a library is no `Promise`
const withThen = (descriptor: PropertyDescriptor): unknown => Object.defineProperty({}, 'then', {enumerable: true, ...descriptor});

const {context} = new ContextFixture();
const threw = 'The check \'shop:price\' in `cleanRunChecks` threw an error. It is not shown, as it may hold data of the page.';
const returnedPromise = 'The check \'shop:price\' in `cleanRunChecks` returned a promise. A check has to be synchronous; its listeners may be async.';

describe('Custom check helpers', () => {
  describe('parseCustomChecks', () => {
    it('should return the checks in the order of their keys, none without a value', () => {
      const price = () => {};
      const label = () => {};

      expect(parseCustomChecks(Object.fromEntries([['shop:price', price], ['a11y:label', label]])))
        .toStrictEqual([{kind: 'shop:price', check: price}, {kind: 'a11y:label', check: label}]);
      expect(parseCustomChecks(Object.assign(Object.create(null), {[kind]: price}))).toStrictEqual([{kind: 'shop:price', check: price}]);
      expect([parseCustomChecks(), parseCustomChecks({})]).toStrictEqual([[], []]);
    });

    it.each([
      {name: 'null', value: null},
      {name: 'false', value: false},
      {name: 'a text', value: 'shop:price'},
      {name: 'an array', value: []},
      {name: 'a function', value() {}},
      {name: 'a Map', value: new Map([['shop:price', () => {}]])},
      {name: 'a class instance', value: new ContextFixture()},
    ])('should reject $name, which is no plain object', ({value}) => {
      expect(() => parseCustomChecks(value)).toThrow(new TypeError('`cleanRunChecks` has to be an object of check functions named like \'shop:price\''));
    });

    it.each([
      {name: 'price', printed: '\'price\''},
      {name: 'Shop:price', printed: '\'Shop:price\''},
      {name: 'shop:a:b', printed: '\'shop:a:b\''},
      {name: 'shop:it\'s\n', printed: String.raw`"shop:it's\n"`},
      {name: '', printed: '\'\''},
    ])('should reject the name $printed', ({name, printed}) => {
      expect(() => parseCustomChecks({[name]() {}}))
        .toThrow(new TypeError(`The name ${printed} in \`cleanRunChecks\` is not \`namespace:kind\` with lowercase letters, digits and '-' on both sides`));
    });

    it.each(['seededToken', undefined, null, {seededToken: 1}])('should reject %j instead of a function without quoting it', value => {
      expect(() => parseCustomChecks({[kind]: value})).toThrow(new TypeError('The check \'shop:price\' in `cleanRunChecks` is not a function'));
    });
  });

  describe('customEntry', () => {
    it('should mask the message, which gets no URL', () => {
      expect(entryOf({message: 'No price at https://app.test/items/42?code=seededToken\nBearer seededToken'}))
        .toStrictEqual({kind: 'shop:price', text: 'No price at /items/:id'});
    });

    it.each([
      {url: 'https://app.test/items/42?code=seededToken', masked: '/items/:id'},
      {url: 'https://ann:seededToken@api.test/a#seededToken', masked: 'https://api.test/a'},
      {url: '  /cart\n', masked: '/cart'},
      {url: '/two words\nand\u0000more', masked: '/two%20words%0Aand%00more'},
      {url: '/cart?a=1 seededToken\nseededToken', masked: '/cart'},
      {url: '/a ann@app.test', masked: '/:id'},
      {url: 'seededToken in free text', masked: '[url]'},
      {url: '', masked: '[url]'},
      {url: 'hunter2:x', masked: '[url]'},
      {url: 'api.test:8080/cart', masked: '[url]'},
      {url: 'error: price missing', masked: '[url]'},
    ])('should mask a URL as $masked', ({url, masked}) => {
      expect(entryOf({url})).toStrictEqual({kind: 'shop:price', text: masked, url: masked});
    });

    it.each(['data', 'blob', 'file', 'about', 'mailto', 'javascript', 'chrome-extension'])('should reduce a URL of the scheme %s to it', scheme => {
      expect(entryOf({url: `${scheme}:seededToken`})).toStrictEqual({kind: 'shop:price', text: `${scheme}:`, url: `${scheme}:`});
    });

    it('should mask the detail apart from the URL, which stays alone in `url`', () => {
      expect(entryOf({url: 'https://app.test/cart?code=seededToken', detail: 'sent Bearer seededToken\nseededToken'}))
        .toStrictEqual({kind: 'shop:price', text: '/cart sent [masked]', url: '/cart'});
      // Joined first, the detail would become a part of the query
      expect(entryOf({url: '/cart?a', detail: '&b=1 was slow'})).toStrictEqual({kind: 'shop:price', text: '/cart &b=1 was slow', url: '/cart'});
    });

    it('should accept empty and missing texts', () => {
      expect([entryOf({message: ''}), entryOf({url: '/cart', detail: ''}), entryOf({message: 'a', url: undefined, detail: undefined})])
        .toStrictEqual([{kind: 'shop:price', text: ''}, {kind: 'shop:price', text: '/cart', url: '/cart'}, {kind: 'shop:price', text: 'a'}]);
    });

    it('should ask for the origins of the page, if there is one, and take no kind from the finding', () => {
      const page = new PageFixture();
      const originsOf = vi.fn(() => appOrigins);
      const entries = [{message: 'a', page, kind: 'page-error'}, {message: 'a', page: null}, {message: 'a'}].map(finding => customEntry('shop:price', finding, originsOf));

      expect(originsOf.mock.calls).toStrictEqual([[page], [undefined], [undefined]]);
      expect(entries).toStrictEqual(Array.from({length: 3}, () => ({kind: 'shop:price', text: 'a'})));
    });

    it('should read every field once, so none can change after it was checked', () => {
      const reads: string[] = [];
      const finding = new Proxy({url: '/cart', detail: 'slow'}, {
        get(target, name): unknown {
          reads.push(String(name));
          return Reflect.get(target, name);
        },
      });

      expect(entryOf(finding).text).toBe('/cart slow');
      expect(reads.toSorted()).toStrictEqual(['detail', 'message', 'page', 'url']);
    });

    const unprintable = {
      toString() {
        return 'seededToken';
      },
    };

    it.each([
      {name: 'nothing', finding: undefined},
      {name: 'null', finding: null},
      {name: 'a text', finding: 'seededToken'},
      {name: 'neither a message nor a URL', finding: {detail: 'seededToken'}},
      {name: 'both a message and a URL', finding: {message: 'seededToken', url: '/cart'}},
      {name: 'a message and a URL that is null', finding: {message: 'seededToken', url: null}},
      {name: 'a message that is no text', finding: {message: unprintable}},
      {name: 'a URL that is no text', finding: {url: new URL('https://app.test/seededToken')}},
      {name: 'a detail that is no text', finding: {url: '/cart', detail: unprintable}},
      {name: 'a detail next to a message', finding: {message: 'a', detail: 'seededToken'}},
      {name: 'a page that is an address', finding: {message: 'a', page: 'https://app.test/seededToken'}},
      {name: 'a page without a main frame', finding: {message: 'a', page: {mainFrame: 'seededToken'}}},
    ])('should throw for $name', ({finding}) => {
      expect(() => entryOf(finding)).toThrow(new TypeError('The check \'shop:price\' in `cleanRunChecks` reported a finding it cannot use: give either a string `message`, '
        + 'or a string `url` with an optional string `detail`. What it passed is not shown.'));
    });
  });

  describe('runCustomCheck', () => {
    it('should call the check once with the context and the report', () => {
      const check = vi.fn();
      const report = vi.fn();

      expect(runCustomCheck({kind: 'shop:price', check}, context, report)).toBeUndefined();
      expect(check.mock.calls).toStrictEqual([[context, report]]);
    });

    it('should name a check that throws, but not what', () => {
      const check = () => {
        throw new Error('seededToken');
      };

      expect(runCustomCheck({kind: 'shop:price', check}, context, () => {})).toBe(threw);
    });

    it('should name a check that returns a promise', async () => {
      expect(runCustomCheck({kind, async check() {}}, context, () => {})).toBe(returnedPromise);
    });

    it('should name a check that returns another thenable, and one whose `then` cannot be read', () => {
      const thenable = withThen({value: vi.fn()});
      const unreadable = withThen({
        get() {
          throw new Error('seededToken');
        },
      });

      expect([thenable, unreadable].map(result => runCustomCheck({kind: 'shop:price', check: () => result}, context, () => {}))).toStrictEqual([returnedPromise, threw]);
    });

    it('should handle the rejection of a promise, which would be printed otherwise', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      const failure = runCustomCheck({
        kind: 'shop:price',
        async check() {
          throw new Error('seededToken');
        },
      }, context, () => {});
      // Node reports unhandled rejections after the microtasks and before the next timer
      await new Promise(resolve => {
        setTimeout(resolve, 0);
      });
      process.off('unhandledRejection', unhandled);

      expect({failure, calls: unhandled.mock.calls}).toStrictEqual({failure: returnedPromise, calls: []});
    });

    it.each([null, 1, 'done', withThen({value: true})])('should ignore the return value %j', value => {
      expect(runCustomCheck({kind: 'shop:price', check: () => value}, context, () => {})).toBeUndefined();
    });
  });
});
