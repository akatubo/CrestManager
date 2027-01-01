import { QueryCache, QueryClient, QueryFunction } from "@tanstack/react-query";

/** Prefer the server's own wording over raw JSON, since this is shown to people. */
export function errorMessage(status: number, text: string): string {
  try {
    const { error, message } = JSON.parse(text);
    if (typeof error === "string") return error;
    if (Array.isArray(error)) {
      const parts = error.map((issue) => issue?.message).filter(Boolean);
      if (parts.length) return parts.join(". ");
    }
    if (typeof message === "string") return message;
  } catch {
    // Not JSON; fall through.
  }
  return `${status}: ${text}`;
}

/** What the server said no to. Its status tells a refusal from a server that is struggling. */
class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    throw new ApiError(res.status, errorMessage(res.status, (await res.text()) || res.statusText));
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // A refresh that fails on a weak connection keeps what is already on screen.
    // It stays marked as out of date, which lib/freshness.ts shows. Being
    // refused is different: that data may no longer be theirs to see.
    onError: (error, query) => {
      if (query.state.data === undefined || (error instanceof ApiError && error.status < 500)) return;
      query.setState({ status: "success", error: null, isInvalidated: true });
    },
  }),
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
