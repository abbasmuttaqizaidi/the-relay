/**
 * Centralized Auth Destination Resolver
 * 
 * Provides a single authority for post-authentication routing decisions across
 * ClerkProvider, SignIn, SignUp, OAuth callbacks, and route-level guards.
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
  pendingContributor?: boolean;
}

export function resolveAuthTarget({
  status,
  returnUrl,
  pendingContributor,
}: ResolveAuthTargetOptions): string {
  // 1. If explicit return URL is present (e.g. from article discussion return), prioritize it
  if (
    returnUrl &&
    returnUrl !== "/" &&
    returnUrl !== "/login" &&
    returnUrl !== "/signup" &&
    !returnUrl.startsWith("/auth")
  ) {
    return returnUrl;
  }

  // 2. If user initiated contributor signup via discussion reply
  if (pendingContributor) {
    return "/profile";
  }

  // 3. Not authenticated
  if (!status?.isAuthenticated) {
    return "/login";
  }

  // 4. Role has not been chosen yet (initial registration)
  if (!status.hasChosenRole) {
    return "/get-started";
  }

  // 5. Role chosen, but onboarding not completed
  if (!status.onboardingCompleted) {
    if (status.userType === "business" && !status.hasBusiness) {
      return "/onboarding";
    }
    return "/insights";
  }

  // 6. Fully onboarded verified business
  if (status.hasBusiness || status.business) {
    return "/opportunities";
  }

  // 7. Community contributor
  return "/insights";
}
