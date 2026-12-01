import { createServerFn } from "@tanstack/react-start";
import { auth } from "@clerk/tanstack-react-start/server";
import {
  UserService,
  isValidPlatformProfileType,
  mapUserRecord,
} from "../services/user.service";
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
          communityProfile: null,
          association: null,
        };
      }

      const statusCacheKey = `onboarding:status:${userId}`;
      const result = await serverCache.getOrSet(statusCacheKey, 15, async () => {
        let legalAckAccepted = false;
        let email = "";
        let clerkName: string | null = null;
        let clerkAvatarUrl: string | null = null;

        const { prisma } = await import("../db/prisma.server");

        // Fetch Clerk snapshot and full DB user (+ owned business & association) in 1 single SQL query
        const [clerkUser, initialUserWithRelations] = await Promise.all([
          getClerkUserSnapshot(userId),
          prisma.user.findUnique({
            where: { clerk_user_id: userId },
            include: {
              businesses: {
                orderBy: { created_at: "asc" },
                take: 1,
              },
              business_members: {
                where: { role: { in: ["pending_associate", "associate"] } },
                orderBy: { created_at: "desc" },
                take: 1,
                include: {
                  business: {
                    select: {
                      id: true,
                      company_name: true,
                      industry: true,
                      logo_url: true,
                      hq_location: true,
                      website: true,
                      status: true,
                    },
                  },
                },
              },
            },
          }),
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
        let dbUser = initialUserWithRelations ? mapUserRecord(initialUserWithRelations) : null;
        if (dbUser) {
          serverCache.set(`user:clerk:${userId}`, dbUser, 300);
        }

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
            communityProfile: null,
            association: null,
            _skipCache: !clerkUser,
          };
        }

        // 4. Resolve owned business & association from single-query relations (avoid sequential DB round-trips)
        const preloadedBiz = initialUserWithRelations?.businesses?.[0];
        let business = preloadedBiz
          ? BusinessService.mapBusinessModel(preloadedBiz)
          : await (async () => {
              // Only query separately if reconciliation linked an existing DB user by email
              if (!initialUserWithRelations) {
                return await BusinessService.getBusinessByOwner(dbUser.id);
              }
              return null;
            })();

        if (business) {
          serverCache.set(`business:owner:${dbUser.id}`, business, 300);
        } else {
          serverCache.set(`business:owner:${dbUser.id}`, null, 300);
        }

        const isKnownNonOwnerRole =
          dbUser.profile_type === "community_member" || dbUser.profile_type === "associate";

        if (!business && email && !isKnownNonOwnerRole) {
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

        const memberRecord = !business ? initialUserWithRelations?.business_members?.[0] : null;
        const association = memberRecord
          ? {
              id: memberRecord.id,
              status: (memberRecord.role === "associate" ? "approved" : "pending") as "approved" | "pending",
              role: memberRecord.role,
              requestedAt:
                memberRecord.created_at instanceof Date
                  ? memberRecord.created_at.toISOString()
                  : String(memberRecord.created_at),
              business: memberRecord.business,
            }
          : null;
        if (initialUserWithRelations) {
          serverCache.set(`association:status:${userId}`, association, 30);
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
          communityProfile: !business ? dbUser : null,
          association,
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
        communityProfile: null,
        association: null,
        error: error instanceof Error ? error.message : "Unauthorized Check",
      };
    }
  });

export type CheckOnboardingStatusFn = typeof checkOnboardingStatus;
