import { GoogleOneTap, useAuth, useClerk } from "@clerk/tanstack-react-start";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useIsSigningOut } from "@/lib/logout";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";

const ONE_TAP_EXCLUDED_PREFIXES = [
  "/admin",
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

const ONE_TAP_PENDING_TIMEOUT_MS = 12_000;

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
 * showing an immediate branded loading screen while Clerk completes One Tap FAPI verification
 * and routing completions through `/auth/callback` for strict role/onboarding resolution.
 */
export function RelayGoogleOneTap() {
  const { isLoaded, isSignedIn } = useAuth();
  const clerk = typeof useClerk === "function" ? useClerk() : null;
  const isSigningOut = useIsSigningOut();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isEligible = shouldRenderGoogleOneTap(pathname, {
    isLoaded,
    isSignedIn,
    isSigningOut,
  });

  useEffect(() => {
    if (!isEligible) {
      setIsAuthenticating(false);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      return;
    }

    const clerkObj = clerk as any;
    if (!clerkObj || typeof clerkObj.authenticateWithGoogleOneTap !== "function") {
      return;
    }

    const origAuthenticate = clerkObj.authenticateWithGoogleOneTap;
    const origCallback = clerkObj.handleGoogleOneTapCallback;

    const startPendingOverlay = () => {
      setIsAuthenticating(true);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => {
        setIsAuthenticating(false);
        timeoutRef.current = null;
      }, ONE_TAP_PENDING_TIMEOUT_MS);
    };

    const clearPendingOverlay = () => {
      setIsAuthenticating(false);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    if (!(origAuthenticate as any).__relayWrapped) {
      const wrappedAuthenticate = async function (this: any, ...args: any[]) {
        startPendingOverlay();
        try {
          return await origAuthenticate.apply(this, args);
        } catch (err) {
          clearPendingOverlay();
          throw err;
        }
      };
      (wrappedAuthenticate as any).__relayWrapped = true;
      clerkObj.authenticateWithGoogleOneTap = wrappedAuthenticate;
    }

    if (typeof origCallback === "function" && !(origCallback as any).__relayWrapped) {
      const wrappedCallback = async function (this: any, ...args: any[]) {
        startPendingOverlay();
        try {
          return await origCallback.apply(this, args);
        } catch (err) {
          clearPendingOverlay();
          throw err;
        }
      };
      (wrappedCallback as any).__relayWrapped = true;
      clerkObj.handleGoogleOneTapCallback = wrappedCallback;
    }

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      if ((clerkObj.authenticateWithGoogleOneTap as any)?.__relayWrapped) {
        clerkObj.authenticateWithGoogleOneTap = origAuthenticate;
      }
      if ((clerkObj.handleGoogleOneTapCallback as any)?.__relayWrapped) {
        clerkObj.handleGoogleOneTapCallback = origCallback;
      }
    };
  }, [isEligible, clerk]);

  if (!isEligible) {
    return null;
  }

  return (
    <>
      {isAuthenticating && (
        <div
          data-testid="google-one-tap-loading"
          className="fixed inset-0 z-50 bg-[#F8FAFC] flex flex-col items-center justify-center px-6 selection:bg-slate-900 selection:text-white"
        >
          <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
            <img
              src={logoUrl}
              alt="The Relay"
              className="h-10 w-auto object-contain mix-blend-multiply opacity-90"
            />
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
              <span className="font-mono text-xs uppercase tracking-widest text-slate-700 font-semibold">
                Completing Authentication
              </span>
            </div>
            <p className="font-mono text-[10px] text-slate-400 uppercase tracking-widest">
              Establishing confidential operator session...
            </p>
          </div>
        </div>
      )}
      <GoogleOneTap
        signInForceRedirectUrl="/auth/callback"
        signUpForceRedirectUrl="/auth/callback"
        cancelOnTapOutside={true}
        itpSupport={true}
        fedCmSupport={true}
      />
    </>
  );
}
