import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
  type SendCallback,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '..';

describe('CSS domain plugin', () => {
  let mockClient: ChromiumCDPFixture;
  let executedCommands: string[];

  const answeringWith = (failingCommand?: string) => {
    mockClient.send.mockImplementation((command: string, callback: SendCallback) => {
      executedCommands.push(command);
      callback(command === failingCommand);
    });
  };

  beforeEach(() => {
    mockClient = new ChromiumCDPFixture();
    executedCommands = [];
  });

  it('should enable the DOM domain before the CSS domain', async () => {
    answeringWith();

    const failed = await nativeChromiumPlugins.cssDomainPlugin(mockClient.client);

    expect({failed, executedCommands}).toStrictEqual({failed: false, executedCommands: ['DOM.enable', 'CSS.enable']});
  });

  it('should resolve true if CSS.enable fails', async () => {
    answeringWith('CSS.enable');

    await expect(nativeChromiumPlugins.cssDomainPlugin(mockClient.client)).resolves.toBe(true);
  });

  it('should resolve true without enabling CSS if DOM.enable fails', async () => {
    answeringWith('DOM.enable');

    const failed = await nativeChromiumPlugins.cssDomainPlugin(mockClient.client);

    expect({failed, executedCommands}).toStrictEqual({failed: true, executedCommands: ['DOM.enable']});
  });
});
