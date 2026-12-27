import {
  defineConfig,
  mergeTests,
  test as base,
  type BrowserContext,
} from '@playwright/test';
import {
  describe,
  expect,
  expectTypeOf,
  it,
} from 'vitest';
import {
  type CleanRunCheck,
  type CleanRunOptions,
  type CleanRunTestOptions,
  test,
} from '.';
import * as entryPoint from '.';

describe('playwright-clean-run', () => {
  it('should export only the test', () => {
    expect(Object.keys(entryPoint)).toStrictEqual(['test']);
  });

  it('should offer its option and the fixture `watchContext` to the types', () => {
    type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

    expectTypeOf<Fixtures['cleanRun']>().toEqualTypeOf<false | CleanRunOptions>();
    expectTypeOf<Fixtures>().toHaveProperty('watchContext').toEqualTypeOf<(context: BrowserContext) => void>();
    // @ts-expect-error -- the option is an object or false
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRun: 1}}).use).toStrictEqual({cleanRun: 1});
  });

  it('should take patterns to ignore and no unknown option', () => {
    const ignore = {url: ['/ads/'], message: [/^Deprecated/]};

    expect(defineConfig<CleanRunTestOptions>({use: {cleanRun: {ignore}}}).use).toStrictEqual({cleanRun: {ignore}});
    // @ts-expect-error -- the option is called `ignore`
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRun: {ignored: ignore}}}).use).toStrictEqual({cleanRun: {ignored: ignore}});
    // @ts-expect-error -- there is no list `urls`
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRun: {ignore: {urls: []}}}}).use).toStrictEqual({cleanRun: {ignore: {urls: []}}});
  });

  it('should take the option from a config and merge with another test', () => {
    const merged = mergeTests(base.extend<{user: string}>({
      user: ['ann', {option: true}],
    }), test);
    type Fixtures = Parameters<Parameters<typeof merged>[2]>[0];

    expectTypeOf<Fixtures['user']>().toEqualTypeOf<string>();
    expectTypeOf<Fixtures['cleanRun']>().toEqualTypeOf<false | CleanRunOptions>();
    expectTypeOf(merged.use).toBeCallableWith({cleanRun: false});
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRun: false}, projects: [{name: 'on', use: {cleanRun: {}}}]}).use).toStrictEqual({cleanRun: false});
  });

  it('should take checks named `namespace:kind`, which report a message or a URL', () => {
    type Fixtures = Parameters<Parameters<typeof test>[2]>[0];
    const kind = 'shop:price';
    const check: CleanRunCheck = (context, report) => {
      context.on('console', message => {
        report({message: message.text(), page: message.page()});
      });
      report({url: '/cart', detail: undefined});
      // @ts-expect-error -- a finding is either a message or a URL
      report({message: 'No price', url: '/cart'});
      // @ts-expect-error -- a detail belongs to a URL
      report({message: 'No price', detail: 'at all'});
    };

    expectTypeOf<Fixtures['cleanRunChecks']>().toEqualTypeOf<Record<`${string}:${string}`, CleanRunCheck>>();
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRunChecks: {[kind]: check}}}).use).toStrictEqual({cleanRunChecks: {[kind]: check}});
    // @ts-expect-error -- a name without a namespace could be one of a built-in kind
    expect(defineConfig<CleanRunTestOptions>({use: {cleanRunChecks: {price: check}}}).use).toStrictEqual({cleanRunChecks: {price: check}});
  });
});
