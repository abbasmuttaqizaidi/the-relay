import { createServerFn } from "@tanstack/react-start";
import { auth } from "@clerk/tanstack-react-start/server";
import { UserService, isValidPlatformProfileType } from "../services/user.service";
import { BusinessService } from "../services/business.service";
import { ProfileType } from "../types";
import {
  getClerkUserSnapshot,
  triggerWelcomeEmailInBackground,
  updateClerkPublicMetadata,
} from "../lib/clerk-metadata.server";
import { serverCache } from "../lib/server-cache";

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

export const checkOnboardingStatus = createServerFn({ method: "GET" })
  .handler(async () => {
    try {
      // 1. Get Clerk user session ID
      const { userId } = await auth();

      if (!userId) {
        return {
          isAuthenticated: false,
          isPlatformUser: false,
          hasBusiness: false,
          dbUserExists: false,
          legalAckAccepted: false,
          profile_type: null,
          hasChosenRole: false,
          onboardingCompleted: false,
        };
      }

      const statusCacheKey = `onboarding:status:${userId}`;
      const result = await serverCache.getOrSet(statusCacheKey, 15, async () => {
        let legalAckAccepted = false;
        let email = "";
        let clerkName: string | null = null;
        let clerkAvatarUrl: string | null = null;

        // Fetch Clerk snapshot and DB user concurrently
        const [clerkUser, initialDbUser] = await Promise.all([
          getClerkUserSnapshot(userId),
          UserService.getUserByClerkId(userId),
        ]);

        // 2. Extract email, basic identity, metadata, and dispatch welcome email asynchronously on first visit
        if (clerkUser) {
          email = clerkUser.email;
          clerkName =
            [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
            clerkUser.username ||
            null;
          clerkAvatarUrl = clerkUser.imageUrl || null;

          if (email && !clerkUser.privateMetadata?.welcome_email_sent) {
            triggerWelcomeEmailInBackground(userId, email, clerkName || undefined);
          }

          if (
            clerkUser.publicMetadata?.legal_ack_accepted ||
            clerkUser.privateMetadata?.legal_ack_accepted ||
            clerkUser.unsafeMetadata?.legal_ack_accepted
          ) {
            legalAckAccepted = true;
          }
        }

        // 3. Provision or reconcile Phase-1 DB user (saves email/name/avatar with profile_type: null)
        const { prisma } = await import("../db/prisma.server");
        let dbUser = initialDbUser;

        if ((!dbUser || (clerkName && !dbUser.name) || (clerkAvatarUrl && !dbUser.avatar_url)) && email) {
          try {
            dbUser = await UserService.reconcileByClerkAndEmail(userId, email, {
              name: clerkName,
              avatar_url: clerkAvatarUrl,
            });
          } catch (reconcileErr) {
            console.error("[checkOnboardingStatus] User reconciliation error:", reconcileErr);
          }
        }

        if (!dbUser) {
          return {
            isAuthenticated: true,
            isPlatformUser: false,
            hasBusiness: false,
            dbUserExists: false,
            legalAckAccepted,
            profile_type: null,
            hasChosenRole: false,
            onboardingCompleted: false,
            _skipCache: !clerkUser,
          };
        }

        // 4. Check if they have a business profile
        let business = await BusinessService.getBusinessByOwner(dbUser.id);

        if (!business && email) {
          const fallbackBiz = await serverCache.getOrSet(
            `business:owner-email-fallback:${dbUser.id}`,
            300,
            async () =>
              await prisma.business.findFirst({
                where: {
                  OR: [
                    { contact_email: { equals: email, mode: "insensitive" } },
                    { owner: { email: { equals: email, mode: "insensitive" } } },
                  ],
                },
              }),
          );
          if (fallbackBiz) {
            if (fallbackBiz.owner_user_id !== dbUser.id) {
              await prisma.business.update({
                where: { id: fallbackBiz.id },
                data: { owner_user_id: dbUser.id },
              });
              await prisma.businessMember.upsert({
                where: {
                  business_id_user_id: {
                    business_id: fallbackBiz.id,
                    user_id: dbUser.id,
                  },
                },
                create: {
                  business_id: fallbackBiz.id,
                  user_id: dbUser.id,
                  role: "owner",
                },
                update: {
                  role: "owner",
                },
              });
            }
            business = BusinessService.mapBusinessModel(fallbackBiz);
            BusinessService.invalidateBusinessCache(business.id, dbUser.id);
            serverCache.set(`business:owner:${dbUser.id}`, business, 300);
          }
        }

        let completedExchanges = 0;
        let activeExchanges = 0;

        if (business) {
          legalAckAccepted = true;
          // Sync Clerk metadata if missing
          if (clerkUser && !clerkUser.publicMetadata?.legal_ack_accepted) {
            try {
              await updateClerkPublicMetadata(userId, {
                legal_ack_accepted: true,
                legal_ack_accepted_at: new Date().toISOString(),
              });
            } catch (_) {}
          }

          try {
            const [completedCount, activeCount] = await Promise.all([
              prisma.exchangeAgreement.count({
                where: {
                  OR: [
                    { owner_business_id: business.id },
                    { interested_business_id: business.id },
                  ],
                  status: "agreed",
                },
              }),
              prisma.interest.count({
                where: {
                  OR: [
                    { requesting_business_id: business.id },
                    { opportunity: { business_id: business.id } },
                  ],
                  status: { in: ["accepted", "in_discussion", "negotiation", "agreement"] },
                },
              }),
            ]);
            completedExchanges = completedCount;
            activeExchanges = activeCount;
          } catch (dbErr) {
            console.error("[checkOnboardingStatus] Error counting exchange telemetry:", dbErr);
          }
        }

        // Evaluate two-phase onboarding lifecycle strictly from profile_type
        const clerkMeta = (clerkUser?.publicMetadata as Record<string, any>) || {};
        const hasBusiness = !!business;

        const phaseState = evaluateOnboardingPhaseState({
          hasBusiness,
          dbProfileType: dbUser?.profile_type,
          clerkPublicMeta: clerkMeta,
        });

        // Self-heal DB/Clerk profile_type when business exists in DB,
        // or reset stale Clerk publicMetadata if DB user is still Phase-1 (profile_type: null).
        if (hasBusiness && dbUser.profile_type !== "business") {
          try {
            await UserService.setProfileType(dbUser.id, "business");
          } catch (_) {}
        } else if (
          !phaseState.isPlatformUser &&
          clerkUser &&
          (clerkMeta.profile_type != null ||
            clerkMeta.role_selected === true ||
            clerkMeta.onboarding_completed === true)
        ) {
          try {
            await updateClerkPublicMetadata(userId, {
              profile_type: null,
              role_selected: false,
              onboarding_completed: false,
            });
          } catch (_) {}
        }

        return {
          isAuthenticated: true,
          isPlatformUser: phaseState.isPlatformUser,
          hasBusiness: !!business,
          dbUserExists: true,
          business,
          profile_type: phaseState.profile_type,
          hasChosenRole: phaseState.hasChosenRole,
          onboardingCompleted: phaseState.onboardingCompleted,
          legalAckAccepted,
          telemetry: {
            completedExchanges,
            activeExchanges,
            reciprocalParity: completedExchanges > 0 ? "100%" : "—",
          },
          _skipCache: !clerkUser && !hasBusiness,
        };
      });

      if ((result as any)._skipCache) {
        serverCache.delete(statusCacheKey);
      }
      const { _skipCache: _, ...cleanResult } = result as any;
      return cleanResult;
    } catch (error) {
      return {
        isAuthenticated: false,
        isPlatformUser: false,
        hasBusiness: false,
        dbUserExists: false,
        legalAckAccepted: false,
        profile_type: null,
        hasChosenRole: false,
        onboardingCompleted: false,
        error: error instanceof Error ? error.message : "Unauthorized Check",
      };
    }
  });

export type CheckOnboardingStatusFn = typeof checkOnboardingStatus;
