import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { serverCache } from "../src/lib/server-cache";

const mockCheckOnboardingStatus = vi.fn();
vi.mock("@/functions/checkOnboardingStatus", () => ({
  checkOnboardingStatus: (...args: any[]) => mockCheckOnboardingStatus(...args),
}));

const mockSendWelcomeEmail = vi.fn();
vi.mock("../src/services/email.service", () => ({
  EmailService: {
    sendWelcomeEmail: (...args: any[]) => mockSendWelcomeEmail(...args),
  },
}));

const mockUpdateUserMetadata = vi.fn();
vi.mock("@clerk/tanstack-react-start/server", () => ({
  auth: vi.fn(),
  clerkClient: () => ({
    users: {
      getUser: vi.fn(),
      updateUserMetadata: (...args: any[]) => mockUpdateUserMetadata(...args),
    },
  }),
}));

describe("Onboarding Sync & Non-Blocking Welcome Email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverCache.clear();
  });

  it("throws SessionSyncPendingError instead of returning isAuthenticated:false when client is signed in", async () => {
    const {
      fetchOnboardingStatusForQuery,
      SessionSyncPendingError,
      clearRecentOnboardingStatus,
    } = await import("../src/lib/onboarding-query");

    clearRecentOnboardingStatus();
    mockCheckOnboardingStatus.mockResolvedValueOnce({
      isAuthenticated: false,
      isPlatformUser: false,
      hasBusiness: false,
      dbUserExists: false,
      legalAckAccepted: false,
      profile_type: null,
      hasChosenRole: false,
      onboardingCompleted: false,
    });

    await expect(fetchOnboardingStatusForQuery(true)).rejects.toBeInstanceOf(
      SessionSyncPendingError,
    );
  });

  it("reuses primed status on /auth/callback -> /get-started handoff without a second server round-trip", async () => {
    const {
      primeOnboardingStatus,
      resolveOnboardingStatusForRoute,
      clearRecentOnboardingStatus,
    } = await import("../src/lib/onboarding-query");

    clearRecentOnboardingStatus();
    const queryClient = new QueryClient();
    const resolvedStatus = {
      isAuthenticated: true,
      isPlatformUser: false,
      hasBusiness: false,
      dbUserExists: true,
      legalAckAccepted: false,
      profile_type: null,
      hasChosenRole: false,
      onboardingCompleted: false,
    };

    primeOnboardingStatus(queryClient, resolvedStatus as any, "user_abc");
    const routeStatus = await resolveOnboardingStatusForRoute(queryClient);

    expect(routeStatus).toEqual(resolvedStatus);
    expect(mockCheckOnboardingStatus).not.toHaveBeenCalled();
  });

  it("dispatches welcome email and Clerk metadata update asynchronously without blocking caller", async () => {
    let resolveEmail!: () => void;
    mockSendWelcomeEmail.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveEmail = resolve;
        }),
    );
    mockUpdateUserMetadata.mockResolvedValueOnce({});

    const { triggerWelcomeEmailInBackground } = await import(
      "../src/lib/clerk-metadata.server"
    );

    // Should return synchronously without waiting for email promise
    triggerWelcomeEmailInBackground("user_bg_1", "founder@company.com", "Ada Lovelace");
    expect(serverCache.has("welcome:dispatched:user_bg_1")).toBe(true);

    // Finish background email send and verify Clerk metadata sync completes afterwards
    await new Promise((r) => setTimeout(r, 10));
    expect(mockSendWelcomeEmail).toHaveBeenCalledWith("founder@company.com", "Ada Lovelace");
    expect(mockUpdateUserMetadata).not.toHaveBeenCalled();

    resolveEmail();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockUpdateUserMetadata).toHaveBeenCalledWith("user_bg_1", {
      privateMetadata: { welcome_email_sent: true },
    });
  });
});
