import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { hasActiveClerkSessionCookie } from "../lib/clerk-cookie";
import { resolveAuthTarget } from "../lib/auth-resolver";
import { resolveOnboardingStatusOnServer } from "../lib/onboarding-status.server";

export const resolveRootEntryRedirect = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  const cookieHeader = headers.get("cookie") || "";

  if (!hasActiveClerkSessionCookie(cookieHeader)) {
    return {
      shouldRedirect: false,
      target: null as string | null,
      status: null,
    };
  }

  const status = await resolveOnboardingStatusOnServer();
  if (!status?.isAuthenticated) {
    return {
      shouldRedirect: false,
      target: null as string | null,
      status: null,
    };
  }

  const target = resolveAuthTarget({ status });
  return {
    shouldRedirect: target !== "/",
    target: target !== "/" ? target : null,
    status,
  };
});
