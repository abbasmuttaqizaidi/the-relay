/**
 * Fast, isomorphic detection of active Clerk session cookies.
 *
 * Clerk leaves `__client_uat=0` (and/or empty `__session=`) on the browser after sign-out.
 * Treating `__client_uat=0` as unauthenticated prevents unnecessary server auth checks
 * and prevents flashes/stalls for public visitors.
 */
export function hasActiveClerkSessionCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;

  // Explicit logged-out marker set by Clerk on sign-out (`__client_uat=0` or suffixed `__client_uat_*=0`)
  const uatMatches = Array.from(
    cookieHeader.matchAll(/(?:^|;\s*)__client_uat(?:_[A-Za-z0-9_-]+)?=([^;\s]*)/g),
  );
  const hasNonZeroUat = uatMatches.some((m) => {
    const num = Number.parseInt(m[1], 10);
    return Number.isFinite(num) && num > 0;
  });

  if (uatMatches.length > 0 && !hasNonZeroUat) {
    return false;
  }

  const sessionMatches = Array.from(
    cookieHeader.matchAll(/(?:^|;\s*)__session(?:_[A-Za-z0-9_-]+)?=([^;\s]*)/g),
  );
  const hasNonEmptySession = sessionMatches.some((m) => m[1].trim().length > 20);

  return hasNonZeroUat || hasNonEmptySession;
}

/**
 * Checks in-memory Clerk instance or browser cookies without firing any network request.
 */
export function hasActiveClerkClientSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage?.getItem("relay_is_signing_out") === "true") {
      return false;
    }

    const clerk = (window as { Clerk?: { loaded?: boolean; user?: unknown; session?: unknown } }).Clerk;
    if (clerk?.loaded) {
      return Boolean(clerk.user || clerk.session);
    }

    return hasActiveClerkSessionCookie(document.cookie);
  } catch {
    return false;
  }
}
