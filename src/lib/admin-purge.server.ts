import { clerkClient } from "@clerk/tanstack-react-start/server";
import { prisma } from "../db/prisma.server";
import { getSupabaseAdmin } from "../db/supabase";
import { BusinessService } from "../services/business.service";
import { serverCache } from "./server-cache";

const SUPER_ADMIN_EMAIL = "nexorembws@gmail.com";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isClerkNotFoundError(err: any): boolean {
  if (!err || typeof err !== "object") return false;
  if (err.status === 404 || err.statusCode === 404) return true;
  if (Array.isArray(err.errors)) {
    return err.errors.some((e: any) => e?.code === "resource_not_found");
  }
  return false;
}

export async function removeStorageFolder(bucket: string, prefix: string): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const { data: entries, error } = await supabase.storage.from(bucket).list(prefix, { limit: 100 });
    if (error || !entries || entries.length === 0) return;

    const filePaths: string[] = [];
    for (const entry of entries) {
      if (!entry.name) continue;
      const fullPath = `${prefix}/${entry.name}`;
      if (entry.id === null) {
        // Subdirectory entry in Supabase Storage list response
        await removeStorageFolder(bucket, fullPath);
      } else {
        filePaths.push(fullPath);
      }
    }

    if (filePaths.length > 0) {
      await supabase.storage.from(bucket).remove(filePaths);
    }
  } catch (err) {
    console.warn(`[Admin Purge] Storage cleanup warning for ${bucket}/${prefix}:`, err);
  }
}

export async function purgeUserAccountFromSystem(params: {
  id: string;
  clerk_user_id: string;
}): Promise<{ success: true; deletedUserId: string | null; deletedBusinessIds: string[] }> {
  const client = clerkClient();
  const emailsToWipe = new Set<string>();

  // 1. Inspect Clerk account first (prevent super-admin self-deletion and capture all Clerk emails)
  let clerkExists = false;
  try {
    const targetClerkUser = await client.users.getUser(params.clerk_user_id);
    clerkExists = true;
    for (const addr of targetClerkUser.emailAddresses || []) {
      const normalized = addr?.emailAddress?.trim().toLowerCase();
      if (normalized) {
        emailsToWipe.add(normalized);
      }
    }
    const primaryEmail =
      targetClerkUser.emailAddresses?.find((e) => e.id === targetClerkUser.primaryEmailAddressId)
        ?.emailAddress ||
      targetClerkUser.emailAddresses?.[0]?.emailAddress ||
      "";
    if (primaryEmail.trim().toLowerCase() === SUPER_ADMIN_EMAIL) {
      throw new Error("Conflict: Super Admin account cannot be deleted.");
    }
  } catch (err: any) {
    if (err?.message?.includes("Conflict:")) {
      throw err;
    }
    if (!isClerkNotFoundError(err)) {
      throw new Error(
        `Failed to verify user in Clerk before purge: ${err?.message || "Clerk API error"}`,
      );
    }
  }

  // 2. Delete from Clerk (only ignore genuine 404 resource_not_found; propagate real failures)
  if (clerkExists) {
    try {
      await client.users.deleteUser(params.clerk_user_id);
      console.log(`[Admin Purge] Deleted user ${params.clerk_user_id} from Clerk.`);
    } catch (clerkErr: any) {
      if (!isClerkNotFoundError(clerkErr)) {
        throw new Error(
          `Failed to delete user from Clerk: ${clerkErr?.message || "Clerk deletion failed"}`,
        );
      }
    }
  }

  // 3. Gather all DB records, business IDs, content IDs, and emails before deleting
  const isDbUuid = UUID_RE.test(params.id);
  const userInDb = await prisma.user.findFirst({
    where: {
      OR: [
        ...(isDbUuid ? [{ id: params.id }] : []),
        { clerk_user_id: params.clerk_user_id },
      ],
    },
    include: {
      businesses: {
        include: {
          opportunities: { select: { id: true } },
          questions: { select: { id: true } },
          knowledge_insights: { select: { id: true } },
        },
      },
    },
  });

  const realUserId = userInDb?.id || (isDbUuid ? params.id : null);
  if (userInDb?.email) {
    emailsToWipe.add(userInDb.email.trim().toLowerCase());
  }

  const businessIds: string[] = [];
  const opportunityIds: string[] = [];
  const questionIds: string[] = [];
  const knowledgeIds: string[] = [];

  for (const biz of userInDb?.businesses || []) {
    businessIds.push(biz.id);
    if (biz.contact_email) {
      emailsToWipe.add(biz.contact_email.trim().toLowerCase());
    }
    for (const opp of biz.opportunities || []) opportunityIds.push(opp.id);
    for (const q of biz.questions || []) questionIds.push(q.id);
    for (const k of biz.knowledge_insights || []) knowledgeIds.push(k.id);
  }

  const emailList = Array.from(emailsToWipe);
  const viewerKeys = [`user:${params.clerk_user_id}`, ...(realUserId ? [`user:${realUserId}`] : [])];
  const contentItemIds = [...questionIds, ...knowledgeIds];
  const logSearchTerms = Array.from(
    new Set(
      [
        params.clerk_user_id,
        ...(realUserId ? [realUserId] : []),
        ...businessIds,
        ...opportunityIds,
        ...emailList,
      ].filter(Boolean),
    ),
  );

  // 4. Wipe Supabase Storage files for owned businesses (logos, knowledge images, question images)
  for (const bizId of businessIds) {
    await Promise.all([
      removeStorageFolder("business-assets", `logos/${bizId}`),
      removeStorageFolder("business-assets", `knowledge/${bizId}`),
      removeStorageFolder("business-assets", `questions/${bizId}`),
    ]);
  }

  // 5. Atomically purge ALL database rows across cascaded AND non-cascaded tables
  await prisma.$transaction(async (tx) => {
    const emailFilters = emailList.map((email) => ({
      email: { equals: email, mode: "insensitive" as const },
    }));

    // 5a. Delete insight comments instead of leaving SetNull author PII (name, email, avatar, content)
    const commentOr: any[] = [
      ...(realUserId ? [{ user_id: realUserId }] : []),
      ...(businessIds.length > 0 ? [{ business_id: { in: businessIds } }] : []),
      ...emailList.map((email) => ({
        author_email: { equals: email, mode: "insensitive" as const },
      })),
    ];
    if (commentOr.length > 0) {
      await tx.insightComment.deleteMany({ where: { OR: commentOr } });
    }

    // 5b. Delete insight views by this user or on their deleted content
    const viewOr: any[] = [
      { viewer_key: { in: viewerKeys } },
      ...(contentItemIds.length > 0 ? [{ item_id: { in: contentItemIds } }] : []),
    ];
    await tx.insightView.deleteMany({ where: { OR: viewOr } });

    // 5c. Delete marketing campaign recipients, contacts, and suppressions (must clear recipients before contacts)
    const matchingContacts =
      emailFilters.length > 0
        ? await tx.marketingContact.findMany({
            where: { OR: emailFilters },
            select: { id: true },
          })
        : [];
    const matchingContactIds = matchingContacts.map((c) => c.id);

    const recipientOr: any[] = [
      { clerk_user_id: params.clerk_user_id },
      ...emailFilters,
      ...(matchingContactIds.length > 0 ? [{ contact_id: { in: matchingContactIds } }] : []),
    ];
    await tx.marketingCampaignRecipient.deleteMany({ where: { OR: recipientOr } });

    if (matchingContactIds.length > 0) {
      await tx.marketingContact.deleteMany({ where: { id: { in: matchingContactIds } } });
    }

    await tx.marketingSuppression.deleteMany({
      where: {
        OR: [{ clerk_user_id: params.clerk_user_id }, ...emailFilters],
      },
    });

    // 5d. Delete activity logs mentioning this user, business IDs, opportunities, or emails
    if (logSearchTerms.length > 0) {
      await tx.activityLog.deleteMany({
        where: {
          OR: logSearchTerms.map((term) => ({
            details: { contains: term, mode: "insensitive" as const },
          })),
        },
      });
    }

    // 5e. Delete owned businesses and the user record (cascading all relational tables)
    if (realUserId) {
      await tx.business.deleteMany({ where: { owner_user_id: realUserId } });
      await tx.user.deleteMany({
        where: {
          OR: [{ id: realUserId }, { clerk_user_id: params.clerk_user_id }],
        },
      });
    } else {
      await tx.user.deleteMany({
        where: { clerk_user_id: params.clerk_user_id },
      });
    }
  });

  // 6. Clear ALL user, Clerk, business, and feed server caches
  serverCache.delete(`user:clerk:${params.clerk_user_id}`);
  serverCache.delete(`user:clerk-name-checked:${params.clerk_user_id}`);
  serverCache.delete(`clerk:user:${params.clerk_user_id}`);
  serverCache.delete(`clerk:meta:${params.clerk_user_id}`);
  serverCache.delete(`onboarding:status:${params.clerk_user_id}`);
  serverCache.delete(`welcome:dispatched:${params.clerk_user_id}`);

  if (realUserId) {
    serverCache.delete(`user:${realUserId}`);
    serverCache.delete(`notifications:user:${realUserId}`);
    serverCache.delete(`business:owner:${realUserId}`);
    serverCache.delete(`business:user-ids:${realUserId}`);
    serverCache.delete(`business:owner-email-fallback:${realUserId}`);
  }

  for (const businessId of businessIds) {
    BusinessService.invalidateBusinessCache(businessId, realUserId || "");
  }
  for (const oppId of opportunityIds) {
    serverCache.delete(`opportunity:id:${oppId}`);
  }
  if (businessIds.length > 0 || realUserId) {
    serverCache.deleteByPrefix("opportunities:");
    serverCache.deleteByPrefix("questions:");
    serverCache.deleteByPrefix("knowledge:");
    serverCache.deleteByPrefix("interests:");
  }

  console.log(
    `[Admin Purge] Completely purged user ${params.clerk_user_id} (${realUserId || "no-db-id"}) and ${businessIds.length} business(es).`,
  );

  return {
    success: true,
    deletedUserId: realUserId,
    deletedBusinessIds: businessIds,
  };
}
