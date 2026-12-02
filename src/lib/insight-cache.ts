import type { QueryClient } from "@tanstack/react-query";

export const INSIGHT_CACHE_STALE_TIME_MS = 1000 * 60 * 15; // 15 minutes
export const INSIGHT_CACHE_GC_TIME_MS = 1000 * 60 * 60; // 60 minutes

/**
 * Returns fresh cached React Query data if available and uninvalidated;
 * otherwise fetches once, stores the result in the queryClient, and returns it.
 */
export async function fetchOrReuseQueryCache<T>(
  queryClient: QueryClient | undefined,
  queryKey: readonly unknown[],
  fetcher: () => Promise<T>,
  staleTimeMs: number = INSIGHT_CACHE_STALE_TIME_MS,
): Promise<T> {
  const cachedState = queryClient?.getQueryState(queryKey);
  const cachedData = queryClient?.getQueryData<T>(queryKey);
  if (
    cachedData !== undefined &&
    cachedState &&
    !cachedState.isInvalidated &&
    Date.now() - cachedState.dataUpdatedAt < staleTimeMs
  ) {
    return cachedData;
  }

  const data = await fetcher();
  queryClient?.setQueryData(queryKey, data);
  return data;
}
