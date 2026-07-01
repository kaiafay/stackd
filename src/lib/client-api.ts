export type ApiError = { message: string; code?: string };

export type ApiResult<T> =
  | { data: T; error: null }
  | { data: null; error: ApiError };

type FetchJsonOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
};

export async function fetchJson<T>(
  url: string,
  options: FetchJsonOptions = {},
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
      body:
        options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
    });

    const payload = response.status === 204 ? null : await response.json();

    if (!response.ok) {
      const body = payload as { error?: string; message?: string } | null;
      return {
        data: null,
        error: {
          code: body?.error,
          message: body?.message ?? body?.error ?? "Request failed",
        },
      };
    }

    return { data: payload as T, error: null };
  } catch (error) {
    return {
      data: null,
      error: {
        message: error instanceof Error ? error.message : "Request failed",
      },
    };
  }
}
