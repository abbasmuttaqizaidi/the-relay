import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

const mockUseAuth = vi.fn();
const mockUseClerk = vi.fn();
const mockUseIsSigningOut = vi.fn();
const mockUseRouterState = vi.fn();

vi.mock("@clerk/tanstack-react-start", () => ({
  GoogleOneTap: (props: Record<string, unknown>) => (
    <div
      data-testid="clerk-google-one-tap"
      data-signin-url={String(props.signInForceRedirectUrl || "")}
      data-signup-url={String(props.signUpForceRedirectUrl || "")}
      data-fedcm={String(props.fedCmSupport)}
      data-itp={String(props.itpSupport)}
    />
  ),
  useAuth: () => mockUseAuth(),
  useClerk: () => mockUseClerk(),
}));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: (opts: { select: (s: { location: { pathname: string } }) => string }) =>
    mockUseRouterState(opts),
}));

vi.mock("@/lib/logout", () => ({
  useIsSigningOut: () => mockUseIsSigningOut(),
}));

import { RelayGoogleOneTap, shouldRenderGoogleOneTap } from "../src/components/RelayGoogleOneTap";

describe("Google One Tap integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUseClerk.mockReturnValue(null);
    mockUseIsSigningOut.mockReturnValue(false);
    mockUseRouterState.mockImplementation(({ select }) => select({ location: { pathname: "/" } }));
  });

  it("allows rendering on signed-out entry routes once Clerk is loaded", () => {
    for (const path of ["/", "/login", "/signup", "/insights", "/solutions/"]) {
      expect(
        shouldRenderGoogleOneTap(path, {
          isLoaded: true,
          isSignedIn: false,
          isSigningOut: false,
        }),
      ).toBe(true);
    }
  });

  it("blocks rendering while unloading, signed in, or signing out", () => {
    expect(
      shouldRenderGoogleOneTap("/", { isLoaded: false, isSignedIn: false, isSigningOut: false }),
    ).toBe(false);
    expect(
      shouldRenderGoogleOneTap("/", { isLoaded: true, isSignedIn: true, isSigningOut: false }),
    ).toBe(false);
    expect(
      shouldRenderGoogleOneTap("/", { isLoaded: true, isSignedIn: false, isSigningOut: true }),
    ).toBe(false);
  });

  it("blocks rendering on callback, onboarding, setup, and legal document routes", () => {
    const blocked = [
      "/auth/callback",
      "/auth/",
      "/sso-callback",
      "/login/sso-callback",
      "/signup/sso-callback",
      "/get-started",
      "/get-started/",
      "/onboarding",
      "/privacy",
      "/privacy-policy",
      "/terms",
      "/terms-of-service",
      "/unsubscribe",
    ];
    for (const path of blocked) {
      expect(
        shouldRenderGoogleOneTap(path, {
          isLoaded: true,
          isSignedIn: false,
          isSigningOut: false,
        }),
      ).toBe(false);
    }
  });

  it("mounts Clerk GoogleOneTap forcing /auth/callback redirect when eligible", () => {
    render(<RelayGoogleOneTap />);
    const el = screen.getByTestId("clerk-google-one-tap");
    expect(el.getAttribute("data-signin-url")).toBe("/auth/callback");
    expect(el.getAttribute("data-signup-url")).toBe("/auth/callback");
    expect(el.getAttribute("data-fedcm")).toBe("true");
    expect(el.getAttribute("data-itp")).toBe("true");
  });

  it("renders nothing when signed in or on /privacy", () => {
    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    const { rerender } = render(<RelayGoogleOneTap />);
    expect(screen.queryByTestId("clerk-google-one-tap")).toBeNull();

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUseRouterState.mockImplementation(({ select }) =>
      select({ location: { pathname: "/privacy" } }),
    );
    rerender(<RelayGoogleOneTap />);
    expect(screen.queryByTestId("clerk-google-one-tap")).toBeNull();
  });

  it("displays immediate authenticating overlay when One Tap starts and clears on rejection", async () => {
    let rejectAuth!: (err: Error) => void;
    const authenticateWithGoogleOneTap = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          rejectAuth = reject;
        }),
    );
    const clerkMock = {
      authenticateWithGoogleOneTap,
      handleGoogleOneTapCallback: vi.fn(),
    };
    mockUseClerk.mockReturnValue(clerkMock);

    render(<RelayGoogleOneTap />);
    expect(screen.queryByTestId("google-one-tap-loading")).toBeNull();

    let pendingPromise!: Promise<unknown>;
    act(() => {
      pendingPromise = clerkMock.authenticateWithGoogleOneTap({ token: "jwt_tok" });
    });

    expect(screen.getByTestId("google-one-tap-loading")).toBeTruthy();

    await act(async () => {
      rejectAuth(new Error("One Tap dismissed"));
      await expect(pendingPromise).rejects.toThrow("One Tap dismissed");
    });

    expect(screen.queryByTestId("google-one-tap-loading")).toBeNull();
  });
});
