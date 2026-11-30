import { describe, it, expect, vi, beforeEach } from "vitest";
import { redirect, isRedirect } from "@tanstack/react-router";
import { serverCache } from "../src/lib/server-cache";

const mockGetUser = vi.fn();
const mockUpdateUserMetadata = vi.fn();

vi.mock("@clerk/tanstack-react-start/server", () => ({
  auth: vi.fn(),
  clerkClient: () => ({
    users: {
      getUser: mockGetUser,
      updateUserMetadata: mockUpdateUserMetadata,
    },
  }),
}));

describe("Role Selection, Metadata Cache & Redirect Guards", () => {
  beforeEach(() => {
    serverCache.clear();
    mockGetUser.mockReset();
    mockUpdateUserMetadata.mockReset();
  });

  it("propagates TanStack Router redirects via isRedirect instead of swallowing them", () => {
    const thrownRedirect = redirect({ to: "/insights", replace: true });

    // Historical bug: `"to" in err` is false because `to` lives on `err.options.to`
    expect("to" in (thrownRedirect as any)).toBe(false);
    expect(isRedirect(thrownRedirect)).toBe(true);
  });

  it("deduplicates concurrent getClerkUserSnapshot calls and caches metadata", async () => {
    const { getClerkUserSnapshot } = await import("../src/lib/clerk-metadata.server");

    mockGetUser.mockResolvedValueOnce({
      emailAddresses: [{ id: "e1", emailAddress: "user@example.com" }],
      primaryEmailAddressId: "e1",
      firstName: "Test",
      lastName: "User",
      publicMetadata: { role_selected: true, account_type: "community_member", profile_type: "community_member" },
      privateMetadata: { welcome_email_sent: true },
      unsafeMetadata: {},
    });

    const [a, b, c] = await Promise.all([
      getClerkUserSnapshot("user_test_1"),
      getClerkUserSnapshot("user_test_1"),
      getClerkUserSnapshot("user_test_1"),
    ]);

    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(a?.publicMetadata.account_type).toBe("community_member");
    expect(b?.publicMetadata.profile_type).toBe("community_member");
    expect(c?.email).toBe("user@example.com");

    // Subsequent call hits 30s serverCache without calling Clerk again
    const d = await getClerkUserSnapshot("user_test_1");
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(d?.publicMetadata.role_selected).toBe(true);
  });

  it("preserves cached metadata when Clerk getUser transiently fails after role selection", async () => {
    const { updateClerkPublicMetadata, getClerkUserSnapshot } = await import(
      "../src/lib/clerk-metadata.server"
    );

    mockUpdateUserMetadata.mockResolvedValueOnce({
      publicMetadata: {
        role_selected: true,
        account_type: "community_member",
        profile_type: "community_member",
        onboarding_completed: false,
      },
    });

    await updateClerkPublicMetadata("user_test_2", {
      role_selected: true,
      account_type: "community_member",
      profile_type: "community_member",
      onboarding_completed: false,
    });

    // Simulate Clerk API rate-limit/outage on subsequent read
    serverCache.delete("clerk:user:user_test_2");
    mockGetUser.mockRejectedValueOnce(new Error("Clerk 429 rate limited"));

    const snapshot = await getClerkUserSnapshot("user_test_2");
    expect(snapshot).not.toBeNull();
    expect(snapshot?.publicMetadata.role_selected).toBe(true);
    expect(snapshot?.publicMetadata.account_type).toBe("community_member");
    expect(snapshot?.publicMetadata.profile_type).toBe("community_member");
  });

  it("retries updateClerkPublicMetadata once and throws if Clerk persistence persistently fails", async () => {
    const { updateClerkPublicMetadata } = await import("../src/lib/clerk-metadata.server");

    // First attempt fails, retry succeeds
    mockUpdateUserMetadata
      .mockRejectedValueOnce(new Error("Temporary Clerk timeout"))
      .mockResolvedValueOnce({
        publicMetadata: { role_selected: true, account_type: "business", profile_type: "business" },
      });

    const merged = await updateClerkPublicMetadata("user_test_3", {
      role_selected: true,
      account_type: "business",
      profile_type: "business",
    });

    expect(mockUpdateUserMetadata).toHaveBeenCalledTimes(2);
    expect(merged.account_type).toBe("business");

    // Persistent failure must throw rather than silently swallowing
    mockUpdateUserMetadata.mockRejectedValue(new Error("Clerk unavailable"));
    await expect(
      updateClerkPublicMetadata("user_test_4", {
        role_selected: true,
        account_type: "community_member",
        profile_type: "community_member",
      }),
    ).rejects.toThrow("Clerk unavailable");
  });
});
