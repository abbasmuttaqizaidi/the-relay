import type { QueryClient } from "@tanstack/react-query";
import { checkOnboardingStatus } from "@/functions/checkOnboardingStatus";

export type OnboardingStatusResult = Awaited<ReturnType<typeof checkOnboardingStatus>>;

const ROUTE_HANDOFF_TTL_MS = 5_000;

let recentStatusHandoff: {
  data: OnboardingStatusResult;
  cachedAt: number;
} | null = null;

/**
 * Thrown inside React Query loaders when Clerk reports `isSignedIn === true` on the client
 * but the server session cookie has not attached yet, preventing `{ isAuthenticated: false }`
 * from being cached as valid fresh data for 1–5 minutes.
 */
export class SessionSyncPendingError extends Error {
  constructor() {
    super("Clerk server session cookie is still propagating.");
    this.name = "SessionSyncPendingError";
  }
}

export function clearRecentOnboardingStatus(): void {
  recentStatusHandoff = null;
}

export function primeOnboardingStatus(
  queryClient: QueryClient,
  status: OnboardingStatusResult | null | undefined,
  userId?: string | null,
): void {
  if (!status?.isAuthenticated) return;

  if (typeof window !== "undefined") {
    recentStatusHandoff = {
      data: status,
      cachedAt: Date.now(),
    };
  }

  if (userId) {
    queryClient.setQueryData(["onboarding-status", userId], status);
    if ("communityProfile" in status) {
      queryClient.setQueryData(["community-profile", userId], (status as any).communityProfile ?? null);
    }
    if ("association" in status) {
      queryClient.setQueryData(["my-association-status"], (status as any).association ?? null);
    }
  }
}

/**
 * Query wrapper for React Query hooks (`AppLayout`, `Navbar`, etc.) that refuses to cache
 * transient `{ isAuthenticated: false }` responses when `isSignedIn` is already true on client.
 */
export async function fetchOnboardingStatusForQuery(
  isSignedIn: boolean | undefined,
): Promise<OnboardingStatusResult | null> {
  if (!isSignedIn) return null;

  const status = await checkOnboardingStatus();
  if (!status?.isAuthenticated) {
    throw new SessionSyncPendingError();
  }

  if (typeof window !== "undefined") {
    recentStatusHandoff = {
      data: status,
      cachedAt: Date.now(),
    };
  }

  return status;
}

/**
 * Route-transition helper used by `/get-started` `beforeLoad` to reuse the freshly resolved
 * onboarding status handed off from `/auth/callback` (eliminating duplicate serial round-trips).
 */
export async function resolveOnboardingStatusForRoute(
  queryClient?: QueryClient,
): Promise<OnboardingStatusResult> {
  if (
    typeof window !== "undefined" &&
    recentStatusHandoff &&
    recentStatusHandoff.data?.isAuthenticated &&
    Date.now() - recentStatusHandoff.cachedAt < ROUTE_HANDOFF_TTL_MS
  ) {
    return recentStatusHandoff.data;
  }

  const status = await checkOnboardingStatus();
  if (status?.isAuthenticated && queryClient) {
    primeOnboardingStatus(queryClient, status);
  }
  return status;
}
