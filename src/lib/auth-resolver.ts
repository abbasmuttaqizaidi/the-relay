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
    userType?: string;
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
  // If the user has not chosen their operating role yet, they MUST strictly be routed to /get-started.
  // No returnUrl or alternate type can bypass this step.
  if (!status.hasChosenRole) {
    return "/get-started";
  }

  // 3. User chose a role, but onboarding is incomplete
  if (!status.onboardingCompleted) {
    if (status.userType === "business" && !status.hasBusiness) {
      return "/onboarding";
    }
    return "/insights";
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
  if (status.hasBusiness || status.business) {
    return "/opportunities";
  }

  // 6. Fully onboarded community contributor
  return "/insights";
}
