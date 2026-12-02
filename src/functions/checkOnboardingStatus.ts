import { createServerFn } from "@tanstack/react-start";
import { evaluateOnboardingPhaseState } from "../lib/onboarding-phase";
import { resolveOnboardingStatusOnServer } from "../lib/onboarding-status.server";

export { evaluateOnboardingPhaseState };

export const checkOnboardingStatus = createServerFn({ method: "GET" }).handler(async () => {
  return await resolveOnboardingStatusOnServer();
});

export type CheckOnboardingStatusFn = typeof checkOnboardingStatus;
