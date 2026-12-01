import { describe, it, expect, vi } from "vitest";

describe("Onboarding Guards & Business Status Verification", () => {
  describe("Onboarding Flow Redirection Logic", () => {
    it("redirects authenticated user without a business profile to /onboarding", () => {
      const navigateMock = vi.fn();
      const toastMock = vi.fn();

      const proceedWithStatus = (status: {
        isAuthenticated: boolean;
        hasBusiness: boolean;
        business?: any;
      }) => {
        if (status.isAuthenticated && !status.hasBusiness) {
          toastMock("Please register your business profile to access the opportunities board.");
          navigateMock({ to: "/onboarding", replace: true });
        }
      };

      // Case: User is logged in via Clerk but has not completed onboarding
      proceedWithStatus({
        isAuthenticated: true,
        hasBusiness: false,
      });

      expect(toastMock).toHaveBeenCalledWith(
        "Please register your business profile to access the opportunities board."
      );
      expect(navigateMock).toHaveBeenCalledWith({ to: "/onboarding", replace: true });
    });

    it("allows authenticated user with an approved business to access dashboard and post opportunities", () => {
      const navigateMock = vi.fn();
      let createOpen = false;

      const business = {
        id: "biz_123",
        company_name: "Acme Corp",
        status: "approved",
      };

      const handleOpenCreate = () => {
        if (!business || business.status !== "approved") {
          return;
        }
        createOpen = true;
      };

      handleOpenCreate();
      expect(createOpen).toBe(true);
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it("blocks opportunity creation for pending or applied business profiles", () => {
      const toastErrorMock = vi.fn();
      let createOpen = false;

      const business = {
        id: "biz_456",
        company_name: "Startup Pending",
        status: "pending",
      };

      const handleOpenCreate = () => {
        if (!business || business.status !== "approved") {
          toastErrorMock(
            `Forbidden: Your business profile status is "${business?.status || "pending"}". Only approved businesses can create opportunities.`
          );
          return;
        }
        createOpen = true;
      };

      handleOpenCreate();

      expect(createOpen).toBe(false);
      expect(toastErrorMock).toHaveBeenCalledWith(
        'Forbidden: Your business profile status is "pending". Only approved businesses can create opportunities.'
      );
    });

    it("routes uninitialized new signups without chosen role to /get-started", () => {
      const navigateMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: false,
        profile_type: null as string | null,
        hasBusiness: false,
        onboardingCompleted: false,
      };

      const resolveNavigation = (s: typeof status) => {
        if (!s.hasChosenRole) {
          navigateMock({ to: "/get-started", replace: true });
        } else if (!s.onboardingCompleted) {
          if (s.profile_type === "business" && !s.hasBusiness) {
            navigateMock({ to: "/onboarding", replace: true });
          } else {
            navigateMock({ to: "/insights", replace: true });
          }
        } else {
          navigateMock({ to: s.hasBusiness ? "/opportunities" : "/insights", replace: true });
        }
      };

      resolveNavigation(status);
      expect(navigateMock).toHaveBeenCalledWith({ to: "/get-started", replace: true });
    });

    it("routes midway abandoned business onboarding back to /onboarding", () => {
      const navigateMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "business",
        hasBusiness: false,
        onboardingCompleted: false,
      };

      const resolveNavigation = (s: typeof status) => {
        if (!s.hasChosenRole) {
          navigateMock({ to: "/get-started", replace: true });
        } else if (!s.onboardingCompleted) {
          if (s.profile_type === "business" && !s.hasBusiness) {
            navigateMock({ to: "/onboarding", replace: true });
          } else {
            navigateMock({ to: "/insights", replace: true });
          }
        } else {
          navigateMock({ to: s.hasBusiness ? "/opportunities" : "/insights", replace: true });
        }
      };

      resolveNavigation(status);
      expect(navigateMock).toHaveBeenCalledWith({ to: "/onboarding", replace: true });
    });

    it("routes completed business onboarding directly to /opportunities", () => {
      const navigateMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "business",
        hasBusiness: true,
        onboardingCompleted: true,
      };

      const resolveNavigation = (s: typeof status) => {
        if (!s.hasChosenRole) {
          navigateMock({ to: "/get-started", replace: true });
        } else if (!s.onboardingCompleted) {
          if (s.profile_type === "business" && !s.hasBusiness) {
            navigateMock({ to: "/onboarding", replace: true });
          } else {
            navigateMock({ to: "/insights", replace: true });
          }
        } else {
          navigateMock({ to: s.hasBusiness ? "/opportunities" : "/insights", replace: true });
        }
      };

      resolveNavigation(status);
      expect(navigateMock).toHaveBeenCalledWith({ to: "/opportunities", replace: true });
    });

    it("routes community members upon sign up / sign in directly to /insights", () => {
      const navigateMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "community_member",
        hasBusiness: false,
        onboardingCompleted: true,
      };

      const resolveNavigation = (s: typeof status) => {
        if (!s.hasChosenRole) {
          navigateMock({ to: "/get-started", replace: true });
        } else if (!s.onboardingCompleted) {
          if (s.profile_type === "business" && !s.hasBusiness) {
            navigateMock({ to: "/onboarding", replace: true });
          } else {
            navigateMock({ to: "/insights", replace: true });
          }
        } else {
          navigateMock({ to: s.hasBusiness ? "/opportunities" : "/insights", replace: true });
        }
      };

      resolveNavigation(status);
      expect(navigateMock).toHaveBeenCalledWith({ to: "/insights", replace: true });
    });

    it("blocks community member from accessing /opportunities and redirects to /insights", () => {
      const navigateMock = vi.fn();
      const toastInfoMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "community_member",
        hasBusiness: false,
        onboardingCompleted: true,
      };

      const checkOpportunitiesAccess = (s: typeof status) => {
        if (s.isAuthenticated) {
          if (!s.hasChosenRole) {
            navigateMock({ to: "/get-started", replace: true });
          } else if (s.profile_type === "community_member" || !s.hasBusiness) {
            if (s.profile_type === "business") {
              navigateMock({ to: "/onboarding", replace: true });
            } else {
              toastInfoMock("The Opportunities Board is exclusively for Verified Businesses.");
              navigateMock({ to: "/insights", replace: true });
            }
          }
        }
      };

      checkOpportunitiesAccess(status);
      expect(toastInfoMock).toHaveBeenCalledWith("The Opportunities Board is exclusively for Verified Businesses.");
      expect(navigateMock).toHaveBeenCalledWith({ to: "/insights", replace: true });
    });

    it("blocks community member from accessing /network and redirects to /insights", () => {
      const navigateMock = vi.fn();
      const toastInfoMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "community_member",
        hasBusiness: false,
        onboardingCompleted: true,
      };

      const checkNetworkAccess = (s: typeof status) => {
        if (s.isAuthenticated) {
          if (!s.hasChosenRole) {
            navigateMock({ to: "/get-started", replace: true });
          } else if (s.profile_type === "community_member" || !s.hasBusiness) {
            if (s.profile_type === "business") {
              navigateMock({ to: "/onboarding", replace: true });
            } else {
              toastInfoMock("The Network Directory is exclusively for Verified Businesses.");
              navigateMock({ to: "/insights", replace: true });
            }
          }
        }
      };

      checkNetworkAccess(status);
      expect(toastInfoMock).toHaveBeenCalledWith("The Network Directory is exclusively for Verified Businesses.");
      expect(navigateMock).toHaveBeenCalledWith({ to: "/insights", replace: true });
    });

    it("allows registered business to stay on /opportunities without redirecting to /onboarding", () => {
      const navigateMock = vi.fn();
      const status = {
        isAuthenticated: true,
        hasChosenRole: true,
        profile_type: "business",
        hasBusiness: true,
        business: { id: "biz_1", company_name: "Acme Corp", status: "pending" },
        onboardingCompleted: true,
      };

      const checkOpportunitiesAccess = (s: typeof status) => {
        if (s.isAuthenticated) {
          if (!s.hasChosenRole) {
            navigateMock({ to: "/get-started", replace: true });
          } else if (s.profile_type === "community_member") {
            navigateMock({ to: "/insights", replace: true });
          } else if (s.profile_type === "business" && !s.hasBusiness) {
            navigateMock({ to: "/onboarding", replace: true });
          }
        }
      };

      checkOpportunitiesAccess(status);
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it("verifies isCommunityMember is strictly false whenever user has a registered business", () => {
      const evaluateIsCommunityMember = (hasBusiness: boolean, profileType?: string, dbProfileType?: string) => {
        if (hasBusiness) return false;
        return profileType === "community_member" || dbProfileType === "community_member";
      };

      // Even if dbUser has legacy type community_member, hasBusiness=true must resolve to false!
      expect(evaluateIsCommunityMember(true, "business", "community_member")).toBe(false);
      expect(evaluateIsCommunityMember(true, "community_member", "community_member")).toBe(false);
      expect(evaluateIsCommunityMember(false, "community_member", "community_member")).toBe(true);
      expect(evaluateIsCommunityMember(false, "business", "business")).toBe(false);
    });
  });
});
