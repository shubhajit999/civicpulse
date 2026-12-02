import { describe, expect, it, vi } from 'vitest';
import {
  apiClient,
  clearStoredAuth,
  getStoredToken,
  normalizeApiError,
  registerUnauthorizedHandler,
  setStoredToken,
} from '../services/apiClient.js';

describe('apiClient & error normalization', () => {
  it('attaches Bearer token from sessionStorage and omits manual Content-Type on FormData', () => {
    setStoredToken('jwt-sample-token-123');

    const handlers = apiClient.interceptors.request.handlers;
    const requestHook = handlers[0].fulfilled;

    const formData = new FormData();
    formData.append('title', 'Broken streetlight');

    const config = requestHook({
      url: '/citizen/issues',
      headers: { 'Content-Type': 'application/json' },
      data: formData,
    });

    expect(config.headers.Authorization).toBe('Bearer jwt-sample-token-123');
    expect(config.headers['Content-Type']).toBeUndefined();
    clearStoredAuth();
  });

  it('normalizes FastAPI string detail and 422 validation arrays consistently', () => {
    expect(
      normalizeApiError({
        response: { status: 403, data: { detail: 'Insufficient permissions.' } },
      }),
    ).toEqual({
      status: 403,
      message: 'Insufficient permissions.',
      fieldErrors: [],
    });

    expect(
      normalizeApiError({
        response: {
          status: 422,
          data: {
            detail: [{ loc: ['body', 'password'], msg: 'Password too short' }],
          },
        },
      }),
    ).toEqual({
      status: 422,
      message: 'password: Password too short',
      fieldErrors: ['password: Password too short'],
    });
  });

  it('clears sessionStorage and fires unauthorized callback on 401 outside /auth/login', async () => {
    setStoredToken('expired-jwt-token');
    const onUnauth = vi.fn();
    const unregister = registerUnauthorizedHandler(onUnauth);

    const responseRejectHook = apiClient.interceptors.response.handlers[0].rejected;

    await expect(
      responseRejectHook({
        config: { url: '/auth/me' },
        response: { status: 401, data: { detail: 'Token expired.' } },
      }),
    ).rejects.toMatchObject({ userMessage: 'Token expired.' });

    expect(getStoredToken()).toBeNull();
    expect(onUnauth).toHaveBeenCalledTimes(1);

    // Login endpoint 401 must NOT trigger session-expired global reset
    setStoredToken('other-token');
    await expect(
      responseRejectHook({
        config: { url: '/auth/login' },
        response: { status: 401, data: { detail: 'Invalid email or password.' } },
      }),
    ).rejects.toMatchObject({ userMessage: 'Invalid email or password.' });
    expect(getStoredToken()).toBe('other-token');
    expect(onUnauth).toHaveBeenCalledTimes(1);

    unregister();
    clearStoredAuth();
  });
});
