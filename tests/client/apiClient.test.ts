import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, apiFetch } from '../../client/src/api/client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('apiFetch', () => {
  it('sends a typed JSON request and parses the response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ value: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = apiFetch<{ value: number }>('/api/example', {
      token: 'session-token',
      body: { skill: 'sql' },
    });
    await expect(request).resolves.toEqual({ value: 42 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/example',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer session-token',
          'Content-Type': 'application/json',
        },
        body: '{"skill":"sql"}',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('preserves API errors and rejects malformed successful responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Not allowed' } }), {
            status: 403,
          }),
        )
        .mockResolvedValueOnce(new Response('not json', { status: 200 })),
    );

    const apiError = await apiFetch('/api/protected').catch((error: unknown) => error);
    expect(apiError).toBeInstanceOf(ApiClientError);
    expect(apiError).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(apiFetch('/api/protected')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 200,
      code: 'INVALID_RESPONSE',
    });
  });

  it('forwards caller cancellation to the request and surfaces network errors', async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener(
          'abort',
          () => reject(new DOMException('Request aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const caller = new AbortController();
    const pending = apiFetch('/api/slow', { signal: caller.signal });
    caller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(requestSignal?.aborted).toBe(true);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(apiFetch('/api/offline')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});
