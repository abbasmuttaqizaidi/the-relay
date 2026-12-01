/**
 * Centralized Auth Destination Resolver
 * 
 * Enforces a strict single standard sign-up flow:
 * Every new user who registers must strictly land on /get-started first.
 * Alternate bypasses (type=community, auto-selection, deep-link bypasses) are removed.
 */

export interface ResolveAuthTargetOptions {
  status?: {
    isAuthenticated?: boolean;
    isPlatformUser?: boolean;
    hasChosenRole?: boolean;
    onboardingCompleted?: boolean;
    hasBusiness?: boolean;
    business?: any;
    profile_type?: string | null;
  } | null;
  returnUrl?: string | null;
}

export function resolveAuthTarget({
  status,
  returnUrl,
}: ResolveAuthTargetOptions): string {
  // 1. Not authenticated -> strictly login
  if (!status?.isAuthenticated) {
    return "/login";
  }

  // 2. Strict Standard Sign-Up Rule (Phase 1 -> Phase 2 gate):
  // If profile_type is null or hasChosenRole is false, user is Clerk-authenticated only
  // and MUST strictly stop at /get-started. No exceptions or returnUrl bypasses!
  const role =
    status.profile_type ||
    (status.hasBusiness || status.business ? "business" : null);

  if (!status.hasChosenRole || !role) {
    return "/get-started";
  }

  // 3. User chose business role, but onboarding / KYB is incomplete
  if (role === "business" && !status.hasBusiness) {
    return "/onboarding";
  }

  // 4. Onboarded user with valid explicit return URL (e.g. returning to discussion)
  if (
    returnUrl &&
    returnUrl !== "/" &&
    returnUrl !== "/login" &&
    returnUrl !== "/signup" &&
    !returnUrl.startsWith("/auth") &&
    returnUrl !== "/get-started"
  ) {
    return returnUrl;
  }

  // 5. Fully onboarded verified business
  if (role === "business" || status.hasBusiness || status.business) {
    return "/opportunities";
  }

  // 6. Community contributor / associate
  if (role === "community_member" || role === "contributor" || role === "associate") {
    return "/insights";
  }

  // Safe fallback: stay on /get-started if ambiguous
  return "/get-started";
}
