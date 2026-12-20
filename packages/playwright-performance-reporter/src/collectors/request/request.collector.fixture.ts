import {
  vi,
} from 'vitest';
import type {
  APIRequestContext,
} from '@playwright/test';

export class ApiRequestContextFixture {
  public get = vi.fn();
  public fetch = vi.fn();
  public post = vi.fn();
  public storageState = vi.fn();

  /**
   * The fixture as the API request context it stands in for, to wrap it
   */
  public get request(): APIRequestContext {
    return this as unknown as APIRequestContext;
  }
}
