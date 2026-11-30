import { createServerFn } from "@tanstack/react-start";
import { resolveOrCreateUserDuringOnboarding } from "../lib/auth.server";
import { BusinessService } from "../services/business.service";
import { createBusinessSchema } from "../validators";

export const createBusiness = createServerFn({ method: "POST" })
  .inputValidator(createBusinessSchema)
  .handler(async ({ data }) => {
    // 1. Authenticate user and initialize DB record if needed
    const user = await resolveOrCreateUserDuringOnboarding();

    // 2. Check if user already owns a business profile
    const existingBusiness = await BusinessService.getBusinessByOwner(user.id);
    if (existingBusiness) {
      throw new Error("Conflict: You already own a registered business profile.");
    }

    // 3. Delegate to Service Layer
    const business = await BusinessService.createBusiness({
      owner_user_id: user.id,
      company_name: data.company_name,
      website: data.website,
      industry: data.industry,
      description: data.description || undefined,
      linkedin_url: data.linkedin_url || undefined,
      logo_url: data.logo_url || undefined,
      hq_location: data.hq_location || undefined,
      founded_year: data.founded_year || undefined,
      company_size: data.company_size || undefined,
      company_type: data.company_type || undefined,
      funding_stage: data.funding_stage || undefined,
      twitter_url: data.twitter_url || undefined,
    });

    // 4. Update user type to "business" in User table and clear user caches
    const { UserService } = await import("../services/user.service");
    await UserService.setUserType(user.id, "business");

    const { serverCache } = await import("../lib/server-cache");
    if (user.clerk_user_id) {
      serverCache.delete(`user:clerk:${user.clerk_user_id}`);
      serverCache.delete(`onboarding:status:${user.clerk_user_id}`);
    }
    serverCache.delete(`user:${user.id}`);
    serverCache.delete(`business:owner-email-fallback:${user.id}`);

    if (user.clerk_user_id) {
      try {
        const { updateClerkPublicMetadata } = await import("../lib/clerk-metadata.server");
        await updateClerkPublicMetadata(user.clerk_user_id, {
          role_selected: true,
          account_type: "business",
          profile_type: "business",
          onboarding_completed: true,
        });
        serverCache.delete(`onboarding:status:${user.clerk_user_id}`);
      } catch (metaErr) {
        console.error("[createBusiness] Failed to update Clerk metadata:", metaErr);
      }
    }

    return business;
  });
export type CreateBusinessFn = typeof createBusiness;
