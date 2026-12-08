export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

const API_TIMEOUT_MS = 20_000;

/**
 * Sends a JSON API request with a timeout, optional session token, and caller cancellation.
 */
export async function apiFetch<TResponse>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<TResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) {
    abortFromCaller();
  } else {
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });
  }
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  try {
    let response: Response;
    try {
      response = await fetch(path, {
        method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw new ApiClientError(
        'Unable to reach the server. Check your connection.',
        0,
        'NETWORK_ERROR',
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (response.ok) {
        throw new ApiClientError(
          'The server returned an invalid response.',
          response.status,
          'INVALID_RESPONSE',
        );
      }
    }

    const errorPayload =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? (payload as { error?: { code?: string; message?: string } }).error
        : undefined;

    if (!response.ok) {
      throw new ApiClientError(
        errorPayload?.message ?? `Request failed (${response.status})`,
        response.status,
        errorPayload?.code ?? 'API_ERROR',
      );
    }

    return payload as TResponse;
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}
