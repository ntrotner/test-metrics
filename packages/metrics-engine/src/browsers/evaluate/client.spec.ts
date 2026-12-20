import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createEvaluateClient,
} from './client';

describe('Evaluate client for browsers without CDP', () => {
  it.each([
    {value: {score: 1}, type: 'object'},
    {value: [1, 2], type: 'object'},
    {value: 42, type: 'number'},
    {value: 'text', type: 'string'},
    {value: true, type: 'boolean'},
    {value: undefined, type: 'undefined'},
    {value: null, type: 'object'},
  ])('should resolve Runtime.evaluate of $value as $type', async ({value, type}) => {
    const evaluate = vi.fn(async (_expression: string): Promise<unknown> => value);
    const client = createEvaluateClient(evaluate, 'firefox');

    await expect(client.Runtime.evaluate({expression: '1 + 1', returnByValue: true})).resolves.toEqual({result: {type, value}});
    expect(evaluate).toHaveBeenCalledWith('1 + 1');
  });

  it('should answer Runtime.evaluate and reject other commands in the callback form', async () => {
    const client = createEvaluateClient(async () => 1, 'webkit');
    const callback = vi.fn();

    client.send('Runtime.evaluate', {expression: '1'}, callback);
    client.send('Performance.getMetrics', callback);
    await new Promise(setImmediate);

    expect(callback).toHaveBeenCalledWith(false, {result: {type: 'number', value: 1}});
    expect(callback).toHaveBeenCalledWith(true, new Error('Performance.getMetrics is not available in webkit'));
  });

  it('should reject every command other than Runtime.evaluate', async () => {
    const evaluate = vi.fn(async (): Promise<unknown> => 1);
    const client = createEvaluateClient(evaluate, 'firefox');

    await expect(client.Profiler.start()).rejects.toThrow('Profiler.start is not available in firefox');
    await expect(client.send('Performance.getMetrics')).rejects.toThrow('Performance.getMetrics is not available in firefox');
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('should resolve the exception of a throwing evaluate', async () => {
    const client = createEvaluateClient(async () => {
      throw new Error('ReferenceError: x is not defined');
    }, 'webkit');

    await expect(client.Runtime.evaluate({expression: 'x'})).resolves.toEqual({
      result: {type: 'object', subtype: 'error'},
      exceptionDetails: {text: 'Error: ReferenceError: x is not defined'},
    });
  });

  it('should evaluate an empty expression when the expression is not a string', async () => {
    const evaluate = vi.fn(async (): Promise<unknown> => undefined);
    const client = createEvaluateClient(evaluate, 'firefox');

    // @ts-expect-error -- an invalid expression, which the client replaces with an empty one
    await client.Runtime.evaluate({expression: 42});

    expect(evaluate).toHaveBeenCalledWith('');
  });

  it('should accept event subscriptions that never fire', () => {
    const client = createEvaluateClient(async () => 1, 'webkit');
    const listener = vi.fn();

    client.on('disconnect', listener);
    const unsubscribe = client.Network.requestWillBeSent(listener);

    expect(unsubscribe).toBeTypeOf('function');
    expect(() => {
      unsubscribe();
    }).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});
