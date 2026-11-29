import { describe, it, expect } from "vitest";
import { resolveAuthTarget } from "../src/lib/auth-resolver";

describe("Centralized Auth Destination Resolver (resolveAuthTarget)", () => {
  it("routes unauthenticated users to /login", () => {
    const target = resolveAuthTarget({
      status: { isAuthenticated: false },
    });
    expect(target).toBe("/login");
  });

  it("routes users who have not yet chosen a role (Case A: midway signup) strictly to /get-started", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: false,
        onboardingCompleted: false,
        hasBusiness: false,
      },
    });
    expect(target).toBe("/get-started");
  });

  it("routes users who selected business role but have not completed KYB onboarding to /onboarding", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: false,
        userType: "business",
        hasBusiness: false,
      },
    });
    expect(target).toBe("/onboarding");
  });

  it("routes fully onboarded verified business operators (Case B) directly to /opportunities", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        userType: "business",
        hasBusiness: true,
        business: { id: "biz_123", status: "verified" },
      },
    });
    expect(target).toBe("/opportunities");
  });

  it("routes community members/contributors to /insights", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        userType: "community_member",
        hasBusiness: false,
      },
    });
    expect(target).toBe("/insights");
  });

  it("prioritizes explicit return URL (e.g. discussion reply deep link)", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        hasBusiness: true,
      },
      returnUrl: "/insights/knowledge/cloud-cost#comment-99",
    });
    expect(target).toBe("/insights/knowledge/cloud-cost#comment-99");
  });

  it("ignores self-referential or invalid return URLs (/login, /signup, /auth/callback)", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        hasBusiness: true,
      },
      returnUrl: "/auth/callback",
    });
    expect(target).toBe("/opportunities");
  });

  it("routes pending discussion comment contributors with pendingContributor flag to /profile", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        hasChosenRole: true,
        onboardingCompleted: false,
        userType: "community_member",
      },
      pendingContributor: true,
    });
    expect(target).toBe("/profile");
  });
});
