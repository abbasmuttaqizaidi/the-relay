import { GoogleOneTap, useAuth } from "@clerk/tanstack-react-start";
import { useRouterState } from "@tanstack/react-router";
import { useIsSigningOut } from "@/lib/logout";

const ONE_TAP_EXCLUDED_PREFIXES = [
  "/auth",
  "/sso-callback",
  "/login/sso-callback",
  "/signup/sso-callback",
  "/get-started",
  "/onboarding",
  "/unsubscribe",
  "/privacy",
  "/privacy-policy",
  "/terms",
  "/terms-of-service",
] as const;

export interface GoogleOneTapEligibilityState {
  isLoaded: boolean;
  isSignedIn?: boolean;
  isSigningOut: boolean;
}

/**
 * Determines whether Clerk's Google One Tap prompt should mount for the current route and auth state.
 */
export function shouldRenderGoogleOneTap(
  pathname: string,
  state: GoogleOneTapEligibilityState,
): boolean {
  if (!state.isLoaded || state.isSignedIn || state.isSigningOut) {
    return false;
  }

  const normalized =
    pathname && pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname || "/";

  return !ONE_TAP_EXCLUDED_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

/**
 * Mounts Clerk Google One Tap for signed-out visitors alongside standard OAuth buttons,
 * routing completions through `/auth/callback` for strict role/onboarding resolution.
 */
export function RelayGoogleOneTap() {
  const { isLoaded, isSignedIn } = useAuth();
  const isSigningOut = useIsSigningOut();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  if (!shouldRenderGoogleOneTap(pathname, { isLoaded, isSignedIn, isSigningOut })) {
    return null;
  }

  return (
    <GoogleOneTap
      signInForceRedirectUrl="/auth/callback"
      signUpForceRedirectUrl="/auth/callback"
      cancelOnTapOutside={true}
      itpSupport={true}
      fedCmSupport={true}
    />
  );
}
