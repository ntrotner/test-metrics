import {
  type StepSelection,
  stepCategories,
  globToRegExp,
} from '@test-metrics/core';
import {
  type ReportedTestStep,
} from '../../../types/reporter.interfaces';

/**
 * Create a filter of the steps to measure, by default every `test.step()`; marks pass any categories and parents
 *
 * @param selection steps to measure
 * @returns whether a step is measured
 */
export function createStepFilter(selection: StepSelection = {}): (step: ReportedTestStep) => boolean {
  const categories = new Set<string>(selection.categories ?? ['test.step']);
  for (const category of categories) {
    if (!new Set<string>(stepCategories).has(category)) {
      throw new Error(`Invalid steps: unknown category "${category}", use one of ${stepCategories.join(', ')}`);
    }
  }

  const titlePattern = globToRegExp(selection.titlePattern ?? '*');
  const isSelected = (step: ReportedTestStep) => categories.has(step.category) && titlePattern.test(step.title);

  return step => {
    // A mark is asked for explicitly by the test, so only its title can deselect it
    if (step.mark === true) {
      return titlePattern.test(step.title);
    }

    if (!isSelected(step)) {
      return false;
    }

    // Every `test.step()` is measured, also nested ones, as without a selection
    if (selection.nested === true || step.category === 'test.step') {
      return true;
    }

    // Measured within the selected step that contains it
    let {parent} = step;
    while (parent) {
      if (isSelected(parent)) {
        return false;
      }

      ({parent} = parent);
    }

    return true;
  };
}
