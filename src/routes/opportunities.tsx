import { createFileRoute, Outlet, redirect, isRedirect } from "@tanstack/react-router";
import { checkOnboardingStatus } from "@/functions/checkOnboardingStatus";

export const Route = createFileRoute("/opportunities")({
  beforeLoad: async () => {
    try {
      const authData = await checkOnboardingStatus();
      if (!authData?.isAuthenticated) {
        throw redirect({ to: "/login", replace: true });
      }

      if (!authData.hasChosenRole) {
        throw redirect({ to: "/get-started", replace: true });
      }

      if (!authData.onboardingCompleted || (authData.userType === "business" && !authData.hasBusiness)) {
        if (authData.userType === "business" && !authData.hasBusiness) {
          throw redirect({ to: "/onboarding", replace: true });
        }
        throw redirect({ to: "/insights", replace: true });
      }

      if (authData.userType === "community_member" || !authData.hasBusiness) {
        throw redirect({ to: "/insights", replace: true });
      }
    } catch (err) {
      if (isRedirect(err)) {
        throw err;
      }
    }
  },
  component: () => <Outlet />,
});
