import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '..';
import {
  storeActionsShimSource,
} from './store-actions-script.consts';

describe('Store actions script plugin', () => {
  it('should register the shim once per client, after enabling the page domain', async () => {
    const fixture = new ChromiumCDPFixture();

    await nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client);
    await nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client);

    expect({
      enable: fixture.Page.enable.mock.calls,
      scripts: fixture.Page.addScriptToEvaluateOnNewDocument.mock.calls,
    }).toStrictEqual({
      enable: [[{}]],
      scripts: [[{source: storeActionsShimSource}]],
    });
  });

  it('should register the shim on each of two clients', async () => {
    const first = new ChromiumCDPFixture();
    const second = new ChromiumCDPFixture();

    await nativeChromiumPlugins.storeActionsScriptPlugin(first.client);
    await nativeChromiumPlugins.storeActionsScriptPlugin(second.client);

    expect([
      first.Page.addScriptToEvaluateOnNewDocument.mock.calls.length,
      second.Page.addScriptToEvaluateOnNewDocument.mock.calls.length,
    ]).toStrictEqual([1, 1]);
  });

  it('should register the shim once for concurrent calls on one client', async () => {
    const fixture = new ChromiumCDPFixture();

    await Promise.all([
      nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client),
      nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client),
      nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client),
    ]);

    expect(fixture.Page.addScriptToEvaluateOnNewDocument.mock.calls).toStrictEqual([[{source: storeActionsShimSource}]]);
  });

  it('should reject a failed registration and retry it on the next call', async () => {
    const fixture = new ChromiumCDPFixture();
    fixture.Page.addScriptToEvaluateOnNewDocument.mockReturnValueOnce(Promise.reject(new Error('Target closed')));

    await expect(nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client)).rejects.toThrow('Target closed');
    await nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client);
    await nativeChromiumPlugins.storeActionsScriptPlugin(fixture.client);

    expect(fixture.Page.addScriptToEvaluateOnNewDocument.mock.calls.length).toBe(2);
  });
});
