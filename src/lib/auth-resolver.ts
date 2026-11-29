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
    hasChosenRole?: boolean;
    onboardingCompleted?: boolean;
    hasBusiness?: boolean;
    business?: any;
    userType?: string | null;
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

  // 2. Strict Standard Sign-Up Rule:
  // If the user has not chosen their operating role yet, or profile_type / userType is null:
  // They MUST strictly be routed to /get-started. No exceptions or returnUrl bypasses!
  const role =
    status.profile_type ||
    status.userType ||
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

  // 6. Community contributor
  if (role === "community_member" || role === "contributor") {
    return "/insights";
  }

  // Safe fallback: stay on /get-started if ambiguous
  return "/get-started";
}
