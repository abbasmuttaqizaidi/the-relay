import { describe, it, expect } from "vitest";
import { resolveAuthTarget } from "../src/lib/auth-resolver";

describe("Strict Standard Sign-Up Resolver (resolveAuthTarget)", () => {
  it("routes unauthenticated visitors to /login", () => {
    const target = resolveAuthTarget({
      status: { isAuthenticated: false },
    });
    expect(target).toBe("/login");
  });

  it("strictly routes ANY new user without chosen role to /get-started", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        isPlatformUser: false,
        hasChosenRole: false,
        onboardingCompleted: false,
        hasBusiness: false,
        profile_type: null,
      },
    });
    expect(target).toBe("/get-started");
  });

  it("strictly routes to /get-started when profile_type is null or unselected", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        isPlatformUser: false,
        hasChosenRole: false,
        profile_type: null,
      },
      returnUrl: "/insights",
    });
    expect(target).toBe("/get-started");
  });

  it("strictly enforces /get-started even if returnUrl was provided (no bypass allowed)", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        isPlatformUser: false,
        hasChosenRole: false,
        onboardingCompleted: false,
        hasBusiness: false,
      },
      returnUrl: "/insights/knowledge/some-slug#comment-123",
    });
    expect(target).toBe("/get-started");
  });

  it("routes users who selected business role but have not completed KYB onboarding to /onboarding", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        isPlatformUser: true,
        hasChosenRole: true,
        onboardingCompleted: false,
        profile_type: "business",
        hasBusiness: false,
      },
    });
    expect(target).toBe("/onboarding");
  });

  it("routes fully onboarded verified business operators directly to /opportunities", () => {
    const target = resolveAuthTarget({
      status: {
        isAuthenticated: true,
        isPlatformUser: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        profile_type: "business",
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
        isPlatformUser: true,
        hasChosenRole: true,
        onboardingCompleted: true,
        profile_type: "community_member",
        hasBusiness: false,
      },
    });
    expect(target).toBe("/insights");
  });

  it("restores explicit return URL for already onboarded users", () => {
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

  it("ignores self-referential or auth URLs (/login, /signup, /auth/callback)", () => {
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
});
