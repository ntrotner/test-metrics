import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../../browsers/chromium/chromium.client.fixture';
import {
  evaluatePageObject,
} from '.';

describe('Page evaluation', () => {
  let mockClient: ChromiumCDPFixture;
  let commands: unknown[][];

  const respondWith = (error: unknown, response: unknown) => {
    mockClient.send.mockImplementation((command: string, parameters: unknown, callback: (error: unknown, response: unknown) => void) => {
      commands.push([command, parameters]);
      callback(error, response);
    });
  };

  beforeEach(() => {
    mockClient = new ChromiumCDPFixture();
    commands = [];
  });

  it('should evaluate the expression by value and return the object it yields', async () => {
    respondWith(undefined, {result: {type: 'object', value: {lcp: 1200}}});

    const value = await evaluatePageObject(mockClient.client, 'read()');

    expect({value, commands}).toStrictEqual({
      value: {lcp: 1200},
      commands: [['Runtime.evaluate', {expression: 'read()', returnByValue: true}]],
    });
  });

  it.each([
    ['a protocol error', new Error('Target closed'), undefined],
    ['an exception in the page', undefined, {result: {type: 'object', subtype: 'error'}, exceptionDetails: {text: 'Uncaught'}}],
    ['a null value', undefined, {result: {type: 'object', subtype: 'null', value: null}}],
    ['a non-object result', undefined, {result: {type: 'number', value: 1}}],
    ['an undefined result', undefined, {result: {type: 'undefined'}}],
  ])('should return undefined for %s', async (_case, error, response) => {
    respondWith(error, response);

    await expect(evaluatePageObject(mockClient.client, 'read()')).resolves.toBeUndefined();
  });
});
