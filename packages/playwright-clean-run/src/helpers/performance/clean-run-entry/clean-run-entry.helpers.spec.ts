import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  distinctEntries,
  isAcceptedEntry,
  parseExtraKinds,
} from '.';

describe('Clean run entry helpers', () => {
  describe('distinctEntries', () => {
    it('should sort by kind, then by text in code units', () => {
      expect(distinctEntries([
        {kind: 'page-error', text: 'a'},
        {kind: 'console-error', text: 'ä'},
        {kind: 'console-error', text: 'b'},
        {kind: 'console-error', text: 'B'},
      ])).toStrictEqual([
        {kind: 'console-error', text: 'B'},
        {kind: 'console-error', text: 'b'},
        {kind: 'console-error', text: 'ä'},
        {kind: 'page-error', text: 'a'},
      ]);
    });

    it('should keep one of equal entries and equal texts of different kinds', () => {
      expect(distinctEntries([
        {kind: 'page-error', text: 'a'},
        {kind: 'console-error', text: 'a'},
        {kind: 'page-error', text: 'a'},
      ])).toStrictEqual([
        {kind: 'console-error', text: 'a'},
        {kind: 'page-error', text: 'a'},
      ]);
    });

    it('should leave its input as it is', () => {
      const entries = [{kind: 'page-error', text: 'b'}, {kind: 'page-error', text: 'a'}] as const;
      distinctEntries(entries);

      expect(entries.map(({text}) => text)).toStrictEqual(['b', 'a']);
    });
  });

  describe('isAcceptedEntry', () => {
    it.each(['console-warning', 'unexpected-host'])('should accept the opt-in kind %s, whose test need not enable it', kind => {
      expect(isAcceptedEntry({kind, text: 'careful'})).toBe(true);
    });

    it('should reject an unknown kind', () => {
      expect(isAcceptedEntry({kind: 'console-warnings', text: 'careful'})).toBe(false);
    });

    it.each(['shop:price', 'a11y:missing-label', '0:-'])('should accept the custom kind %s, which no check has to report', kind => {
      expect(isAcceptedEntry({kind, text: 'careful'})).toBe(true);
    });

    it.each([
      'shop:', ':price', ':', 'shop:price:', 'shop::price', 'Shop:price', 'shop:pri ce', 'shop:price\n', 'shop_a:price', 'shöp:price', ['shop:price'], null,
    ])('should reject the kind %j, which is no `namespace:kind`', kind => {
      expect(isAcceptedEntry({kind, text: 'careful'})).toBe(false);
    });
  });

  describe('parseExtraKinds', () => {
    it.each([
      {value: undefined, kinds: []},
      {value: [], kinds: []},
      {value: ['console-warning'], kinds: ['console-warning']},
      {value: ['console-warning', 'console-warning'], kinds: ['console-warning']},
      {value: ['unexpected-host', 'console-warning'], kinds: ['unexpected-host', 'console-warning']},
    ])('should enable $kinds with $value', ({value, kinds}) => {
      expect([...parseExtraKinds(value)]).toStrictEqual(kinds);
    });

    it.each([null, false, 'console-warning', {length: 0}, new Set(['console-warning'])])('should reject %o, which is no array', value => {
      expect(() => parseExtraKinds(value)).toThrow(new TypeError('`extraKinds` of `cleanRun` has to be an array of the kinds \'console-warning\', \'unexpected-host\''));
    });

    it.each([
      {value: ['console-warnings'], printed: '\'console-warnings\''},
      {value: ['console-warning', 'Console-Warning'], printed: '\'Console-Warning\''},
      {value: ['console-error'], printed: '\'console-error\''},
      {value: [['console-warning']], printed: '[ \'console-warning\' ]'},
      {value: [null], printed: 'null'},
      // oxlint-disable-next-line eslint/no-sparse-arrays -- a hole must not pass as no kind at all
      {value: ['console-warning', , 'console-warning'], printed: 'undefined'},
    ])('should reject $printed, which is no opt-in kind', ({value, printed}) => {
      expect(() => parseExtraKinds(value)).toThrow(new TypeError(`The value ${printed} in \`extraKinds\` of \`cleanRun\` is not one of 'console-warning', 'unexpected-host'`));
    });
  });
});
