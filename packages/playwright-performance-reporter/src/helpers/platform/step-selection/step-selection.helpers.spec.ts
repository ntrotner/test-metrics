import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type StepSelection,
} from '@test-metrics/core';
import {
  TestStepFixture,
} from '../test-step/test-step.helpers.fixture';
import {
  createStepFilter,
} from '.';

const step = (category: string, title: string, parent?: TestStepFixture) => new TestStepFixture(category, title, parent);

describe('Step selection', () => {
  const outer = step('test.step', 'Open profile');
  const navigation = step('pw:api', 'Navigate to "/profile"', outer);
  const click = step('pw:api', 'Click getByRole(\'link\')', outer);
  const topLevelNavigation = step('pw:api', 'Navigate to "/"');
  const assertion = step('expect', 'Expect "toHaveURL"', outer);

  it('should measure every test.step() by default', () => {
    const isMeasured = createStepFilter();

    expect([outer, navigation, click, assertion].map(entry => isMeasured(entry))).toStrictEqual([true, false, false, false]);
    expect(isMeasured(step('test.step', 'inner', outer))).toBe(true);
  });

  it('should measure the selected categories and titles', () => {
    const isMeasured = createStepFilter({categories: ['pw:api'], titlePattern: 'Navigate to *'});

    expect([outer, navigation, click, topLevelNavigation, assertion].map(entry => isMeasured(entry))).toStrictEqual([false, true, false, true, false]);
  });

  it('should skip selected steps within selected steps unless nested', () => {
    const selection: StepSelection = {categories: ['test.step', 'pw:api']};

    expect([outer, navigation, click].map(createStepFilter(selection))).toStrictEqual([true, false, false]);
    expect(createStepFilter(selection)(step('test.step', 'inner', outer))).toBe(true);
    expect([outer, navigation, click].map(createStepFilter({...selection, nested: true}))).toStrictEqual([true, true, true]);
  });

  it('should throw on unknown categories', () => {
    // @ts-expect-error -- an unknown category, which is rejected at runtime
    expect(() => createStepFilter({categories: ['test.attach']})).toThrow('Invalid steps: unknown category "test.attach"');
  });
});
