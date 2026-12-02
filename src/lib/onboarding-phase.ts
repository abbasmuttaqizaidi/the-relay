import { isValidPlatformProfileType } from "../services/user.service";
import type { ProfileType } from "../types";

/**
 * Pure two-phase onboarding state resolver:
 * - Phase 1 (profile_type === null): Clerk authenticated only; NOT a platform user yet.
 *   Both hasChosenRole (role selection) and onboardingCompleted MUST strictly be false.
 * - Phase 2 (profile_type is "business" | "community_member" | "associate"): Active platform user.
 */
export function evaluateOnboardingPhaseState(params: {
  hasBusiness: boolean;
  dbProfileType?: unknown;
  clerkPublicMeta?: Record<string, any> | null;
}): {
  profile_type: ProfileType | null;
  hasChosenRole: boolean;
  onboardingCompleted: boolean;
  isPlatformUser: boolean;
} {
  const { hasBusiness, dbProfileType, clerkPublicMeta } = params;
  const meta = clerkPublicMeta || {};
  const explicitNullInClerk = "profile_type" in meta && meta.profile_type === null;
  const validDbProfileType = isValidPlatformProfileType(dbProfileType) ? dbProfileType : null;

  // Phase 2 requires either an owned DB Business or a persisted non-null DB profile_type
  // (ignoring stale Clerk publicMetadata when the DB user is still Phase-1 profile_type: null).
  const profile_type: ProfileType | null = hasBusiness
    ? "business"
    : explicitNullInClerk
      ? null
      : validDbProfileType;

  const isPlatformUser = profile_type !== null;
  const hasChosenRole = isPlatformUser;

  let onboardingCompleted = false;
  if (isPlatformUser) {
    if (profile_type === "business") {
      onboardingCompleted = hasBusiness;
    } else if (profile_type === "community_member" || profile_type === "associate") {
      onboardingCompleted = meta.onboarding_completed === true;
    }
  }

  return {
    profile_type,
    hasChosenRole,
    onboardingCompleted,
    isPlatformUser,
  };
}
