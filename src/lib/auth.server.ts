import { auth } from "@clerk/tanstack-react-start/server";
import { UserService, isValidPlatformProfileType } from "../services/user.service";
import { User } from "../types";
import { prisma } from "../db/prisma.server";
import { getClerkUserSnapshot, triggerWelcomeEmailInBackground } from "./clerk-metadata.server";
import { serverCache } from "./server-cache";

function extractClerkIdentity(clerkUser: Awaited<ReturnType<typeof getClerkUserSnapshot>>) {
  const name = clerkUser
    ? [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
      clerkUser.username ||
      null
    : null;
  const avatar_url = clerkUser?.imageUrl || null;
  return { name, avatar_url };
}

/**
 * Resolves a Phase-2 activated platform user on the server side.
 *
 * Phase 1 (Clerk authenticated, profile_type === null) users MAY exist in `users`
 * with synced email/name/avatar_url, but are NOT treated as active platform users
 * until `profile_type` is chosen ("business" | "community_member" | "associate").
 */
export async function getAuthenticatedUser(): Promise<User> {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("Unauthorized: Missing Clerk authentication session context.");
  }

  let dbUser = await UserService.getUserByClerkId(userId);
  if (!dbUser) {
    try {
      const clerkUser = await getClerkUserSnapshot(userId);
      const email = clerkUser?.email || "";
      if (email) {
        dbUser = await UserService.reconcileByClerkAndEmail(
          userId,
          email,
          extractClerkIdentity(clerkUser),
        );
      }
    } catch (resolveErr) {
      console.error("[getAuthenticatedUser] Email resolution fallback error:", resolveErr);
    }
  }

  if (!dbUser || !dbUser.email) {
    throw new Error(
      "Unauthorized: User is not fully registered with email in both Clerk and database.",
    );
  }

  if (!isValidPlatformProfileType(dbUser.profile_type)) {
    throw new Error(
      "Unauthorized: Platform profile setup is incomplete. Please select a profile_type first.",
    );
  }

  return dbUser;
}

/**
 * Resolves the authenticated Clerk user on the server side during Phase-1/Phase-2 onboarding,
 * syncing email/name/avatar from Clerk into DB while leaving `profile_type` null until chosen.
 */
export async function resolveOrCreateUserDuringOnboarding(): Promise<User> {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("Unauthorized: Missing Clerk authentication session context.");
  }

  const [clerkUser, existingDbUser] = await Promise.all([
    getClerkUserSnapshot(userId),
    UserService.getUserByClerkId(userId),
  ]);

  const email = clerkUser?.email || existingDbUser?.email || "";
  const clerkIdentity = extractClerkIdentity(clerkUser);

  if (!email) {
    throw new Error("Conflict: A verified email address must exist in Clerk to complete sign up.");
  }

  let dbUser: User | null = existingDbUser;
  if (!dbUser) {
    console.log(`[Clerk Auth Sync] Provisioning Phase-1 Clerk user in DB: ${userId}`);
    dbUser = await UserService.reconcileByClerkAndEmail(userId, email, clerkIdentity);

    if (clerkUser && !clerkUser.privateMetadata?.welcome_email_sent) {
      triggerWelcomeEmailInBackground(userId, email, clerkIdentity.name || undefined);
    }
  } else if (!dbUser.email || (clerkIdentity.name && !dbUser.name) || (clerkIdentity.avatar_url && !dbUser.avatar_url)) {
    const updated = await prisma.user.update({
      where: { id: dbUser.id },
      data: {
        email,
        ...(clerkIdentity.name && !dbUser.name ? { name: clerkIdentity.name } : {}),
        ...(clerkIdentity.avatar_url && !dbUser.avatar_url
          ? { avatar_url: clerkIdentity.avatar_url, avatar_type: "photo" }
          : {}),
      },
    });
    dbUser = {
      id: updated.id,
      clerk_user_id: updated.clerk_user_id,
      email: updated.email,
      profile_type: isValidPlatformProfileType(updated.profile_type) ? updated.profile_type : null,
      name: updated.name || null,
      handle: updated.handle || null,
      title: updated.title || null,
      bio: updated.bio || null,
      avatar_type: updated.avatar_type || "monogram",
      avatar_url: updated.avatar_url || null,
      expertise_domain: updated.expertise_domain || null,
      linkedin_url: updated.linkedin_url || null,
      created_at: updated.created_at.toISOString(),
    };

    serverCache.set(`user:clerk:${updated.clerk_user_id}`, dbUser, 300);
  }

  if (!dbUser) {
    throw new Error("Internal Server Error: Failed to resolve database user.");
  }

  return dbUser;
}
