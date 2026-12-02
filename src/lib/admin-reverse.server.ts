import { prisma } from "../db/prisma.server";
import { getSupabaseAdmin } from "../db/supabase";
import { updateClerkPublicMetadata } from "./clerk-metadata.server";
import { BusinessService } from "../services/business.service";
import { serverCache } from "./server-cache";
import { removeStorageFolder } from "./admin-purge.server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReverseUserToCommunityResult {
  success: true;
  userId: string;
  clerkUserId: string;
  profile_type: "community_member";
  removedBusinessIds: string[];
}

interface ReverseTargetRecord {
  id: string;
  clerk_user_id: string | null;
  businessIds: string[];
  opportunityIds: string[];
  source: "prisma" | "supabase";
}

function isDbConnectivityError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  if (code === "P1001" || code === "P1008" || code === "P1017") {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err || "");
  return /Can't reach database server|ECONNRESET|ETIMEDOUT|ECONNREFUSED|Connection terminated|timeout exceeded/i.test(
    msg,
  );
}

async function withPrismaConnectivityRetry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    if (!isDbConnectivityError(err)) {
      throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    return await operation();
  }
}

async function fetchTargetViaSupabaseRest(params: {
  id: string;
  clerk_user_id: string;
  isDbUuid: boolean;
}): Promise<ReverseTargetRecord | null> {
  const supabase = getSupabaseAdmin();
  if (typeof (supabase as { from?: unknown }).from !== "function") {
    return null;
  }

  let userRow: { id: string; clerk_user_id: string | null } | null = null;
  if (params.isDbUuid) {
    const { data, error } = await supabase
      .from("users")
      .select("id, clerk_user_id")
      .eq("id", params.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    userRow = data;
  }

  if (!userRow) {
    const { data, error } = await supabase
      .from("users")
      .select("id, clerk_user_id")
      .eq("clerk_user_id", params.clerk_user_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    userRow = data;
  }

  if (!userRow) {
    return null;
  }

  const { data: businesses, error: bizErr } = await supabase
    .from("businesses")
    .select("id")
    .eq("owner_user_id", userRow.id);
  if (bizErr) throw new Error(bizErr.message);

  const businessIds = (businesses || []).map((b: { id: string }) => b.id);
  let opportunityIds: string[] = [];

  if (businessIds.length > 0) {
    const { data: opps, error: oppErr } = await supabase
      .from("opportunities")
      .select("id")
      .in("business_id", businessIds);
    if (oppErr) throw new Error(oppErr.message);
    opportunityIds = (opps || []).map((o: { id: string }) => o.id);
  }

  return {
    id: userRow.id,
    clerk_user_id: userRow.clerk_user_id,
    businessIds,
    opportunityIds,
    source: "supabase",
  };
}

async function findReverseTarget(params: {
  id: string;
  clerk_user_id: string;
}): Promise<ReverseTargetRecord> {
  const isDbUuid = UUID_RE.test(params.id);

  try {
    const userInDb = await withPrismaConnectivityRetry(() =>
      prisma.user.findFirst({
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
            },
          },
        },
      }),
    );

    if (!userInDb) {
      throw new Error("User record not found in database.");
    }

    return {
      id: userInDb.id,
      clerk_user_id: userInDb.clerk_user_id,
      businessIds: (userInDb.businesses || []).map((b) => b.id),
      opportunityIds: (userInDb.businesses || []).flatMap((b) =>
        (b.opportunities || []).map((o) => o.id),
      ),
      source: "prisma",
    };
  } catch (err) {
    if (!isDbConnectivityError(err)) {
      throw err;
    }

    const supabase = getSupabaseAdmin();
    if (typeof (supabase as { from?: unknown }).from !== "function") {
      throw err;
    }

    console.warn(
      "[Admin Reverse] Prisma unreachable, falling back to Supabase REST API:",
      err instanceof Error ? err.message : err,
    );

    const target = await fetchTargetViaSupabaseRest({
      ...params,
      isDbUuid,
    });
    if (!target) {
      throw new Error("User record not found in database.");
    }
    return target;
  }
}

async function applyReverseViaSupabaseRest(
  userId: string,
  businessIds: string[],
): Promise<void> {
  const supabase = getSupabaseAdmin();

  if (businessIds.length > 0) {
    const { error: delErr } = await supabase
      .from("businesses")
      .delete()
      .eq("owner_user_id", userId);
    if (delErr) {
      throw new Error(delErr.message);
    }
  }

  const { error: updErr } = await supabase
    .from("users")
    .update({ profile_type: "community_member" })
    .eq("id", userId);
  if (updErr) {
    throw new Error(updErr.message);
  }
}

/**
 * Reverses a Business account back to a Community Member profile:
 * - Removes any owned Business records (and their uploaded assets) so onboarding guards
 *   do not auto-promote the account back to "business".
 * - Preserves the User row, contributor profile fields, and all InsightComment records.
 * - Updates users.profile_type and Clerk publicMetadata to "community_member", and clears caches.
 */
export async function reverseUserToCommunityAccount(params: {
  id: string;
  clerk_user_id: string;
}): Promise<ReverseUserToCommunityResult> {
  const target = await findReverseTarget(params);

  for (const bizId of target.businessIds) {
    await Promise.all([
      removeStorageFolder("business-assets", `logos/${bizId}`),
      removeStorageFolder("business-assets", `knowledge/${bizId}`),
      removeStorageFolder("business-assets", `questions/${bizId}`),
    ]);
  }

  if (target.source === "supabase") {
    await applyReverseViaSupabaseRest(target.id, target.businessIds);
  } else {
    try {
      await withPrismaConnectivityRetry(() =>
        prisma.$transaction(async (tx) => {
          if (target.businessIds.length > 0) {
            await tx.business.deleteMany({
              where: { owner_user_id: target.id },
            });
          }

          await tx.user.update({
            where: { id: target.id },
            data: { profile_type: "community_member" },
          });
        }),
      );
    } catch (err) {
      const supabase = getSupabaseAdmin();
      if (!isDbConnectivityError(err) || typeof (supabase as { from?: unknown }).from !== "function") {
        throw err;
      }
      await applyReverseViaSupabaseRest(target.id, target.businessIds);
    }
  }

  const clerkId = target.clerk_user_id || params.clerk_user_id;
  if (clerkId) {
    try {
      await updateClerkPublicMetadata(clerkId, {
        role_selected: true,
        profile_type: "community_member",
        onboarding_completed: true,
      });
    } catch (metaErr) {
      console.error("[Admin Reverse] Failed to update Clerk metadata:", metaErr);
    }

    serverCache.delete(`user:clerk:${clerkId}`);
    serverCache.delete(`clerk:user:${clerkId}`);
    serverCache.delete(`clerk:meta:${clerkId}`);
    serverCache.delete(`onboarding:status:${clerkId}`);
  }

  serverCache.delete(`user:${target.id}`);
  serverCache.delete(`business:owner:${target.id}`);
  serverCache.delete(`business:user-ids:${target.id}`);
  serverCache.delete(`business:owner-email-fallback:${target.id}`);

  for (const bizId of target.businessIds) {
    BusinessService.invalidateBusinessCache(bizId, target.id);
  }
  for (const oppId of target.opportunityIds) {
    serverCache.delete(`opportunity:id:${oppId}`);
  }
  if (target.businessIds.length > 0) {
    serverCache.deleteByPrefix("opportunities:");
    serverCache.deleteByPrefix("questions:");
    serverCache.deleteByPrefix("knowledge:");
    serverCache.deleteByPrefix("interests:");
  }

  return {
    success: true,
    userId: target.id,
    clerkUserId: clerkId,
    profile_type: "community_member",
    removedBusinessIds: target.businessIds,
  };
}
