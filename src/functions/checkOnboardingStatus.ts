import { createServerFn } from "@tanstack/react-start";
import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { UserService } from "../services/user.service";
import { BusinessService } from "../services/business.service";
import { EmailService } from "../services/email.service";
import {
  getClerkUserSnapshot,
  markCachedWelcomeEmailSent,
  updateClerkPublicMetadata,
} from "../lib/clerk-metadata.server";
import { serverCache } from "../lib/server-cache";

export const checkOnboardingStatus = createServerFn({ method: "GET" })
  .handler(async () => {
    try {
      // 1. Get Clerk user session ID
      const { userId } = await auth();

      if (!userId) {
        return {
          isAuthenticated: false,
          hasBusiness: false,
          dbUserExists: false,
          legalAckAccepted: false,
          userType: null,
          profile_type: null,
          hasChosenRole: false,
          onboardingCompleted: false,
        };
      }

      const statusCacheKey = `onboarding:status:${userId}`;
      const result = await serverCache.getOrSet(statusCacheKey, 15, async () => {
        let legalAckAccepted = false;
        let email = "";

        // Fetch Clerk snapshot and DB user concurrently
        const [clerkUser, initialDbUser] = await Promise.all([
          getClerkUserSnapshot(userId),
          UserService.getUserByClerkId(userId),
        ]);

        // 2. Extract email, metadata, and dispatch welcome email on first visit if not already sent
        if (clerkUser) {
          email = clerkUser.email;

          try {
            if (email && !clerkUser.privateMetadata?.welcome_email_sent) {
              const client = clerkClient();
              const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ");
              await EmailService.sendWelcomeEmail(email, name || undefined);
              await client.users.updateUserMetadata(userId, {
                privateMetadata: { welcome_email_sent: true },
              });
              markCachedWelcomeEmailSent(userId);
              console.log(`[Welcome Email] Successfully dispatched welcome email to ${email} (${userId})`);
            }
          } catch (emailErr) {
            console.error("[checkOnboardingStatus] Welcome email check error:", emailErr);
          }

          if (
            clerkUser.publicMetadata?.legal_ack_accepted ||
            clerkUser.privateMetadata?.legal_ack_accepted ||
            clerkUser.unsafeMetadata?.legal_ack_accepted
          ) {
            legalAckAccepted = true;
          }
        }

        // 3. Check if the user is registered in the database Users table (or resolve by email)
        const { prisma } = await import("../db/prisma.server");
        let dbUser = initialDbUser;

        if (!dbUser && email) {
          const userByEmail = await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });

          if (userByEmail) {
            await prisma.user.update({
              where: { id: userByEmail.id },
              data: { clerk_user_id: userId },
            });
            dbUser = {
              id: userByEmail.id,
              clerk_user_id: userId,
              email: userByEmail.email,
              type: (userByEmail.type as any) || "business",
              created_at: userByEmail.created_at.toISOString(),
            };
            serverCache.set(`user:clerk:${userId}`, dbUser, 300);
          } else {
            try {
              dbUser = await UserService.createUser({ clerk_user_id: userId, email });
            } catch (_) {}
          }
        }

        if (!dbUser) {
          return {
            isAuthenticated: true,
            hasBusiness: false,
            dbUserExists: false,
            legalAckAccepted,
            userType: null,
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

        // Evaluate onboarding lifecycle
        const clerkMeta = (clerkUser?.publicMetadata as Record<string, any>) || {};
        const hasBusiness = !!business;

        // A user has explicitly chosen a role if:
        // 1. They already own a registered business in the DB
        // 2. They explicitly chose a role via /get-started (persisted in Clerk metadata)
        const hasChosenRole = Boolean(
          hasBusiness ||
          clerkMeta.role_selected === true ||
          (typeof clerkMeta.account_type === "string" && clerkMeta.account_type.length > 0) ||
          (typeof clerkMeta.profile_type === "string" && clerkMeta.profile_type.length > 0)
        );

        // If role has not been chosen yet, userType / profile_type MUST STRICTLY be null!
        const userType: "business" | "community_member" | null = hasChosenRole
          ? hasBusiness
            ? "business"
            : ((clerkMeta.profile_type ||
                clerkMeta.account_type ||
                (dbUser?.type === "community_member" ? "community_member" : "business")) as any)
          : null;

        let onboardingCompleted = false;
        if (hasChosenRole && userType) {
          if (userType === "business") {
            onboardingCompleted = hasBusiness;
          } else if (userType === "community_member") {
            onboardingCompleted = clerkMeta.onboarding_completed === true;
          }
        }

        return {
          isAuthenticated: true,
          hasBusiness: !!business,
          dbUserExists: true,
          business,
          userType,
          profile_type: userType,
          hasChosenRole,
          onboardingCompleted,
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
        hasBusiness: false,
        dbUserExists: false,
        legalAckAccepted: false,
        userType: null,
        profile_type: null,
        hasChosenRole: false,
        onboardingCompleted: false,
        error: error instanceof Error ? error.message : "Unauthorized Check",
      };
    }
  });

export type CheckOnboardingStatusFn = typeof checkOnboardingStatus;
