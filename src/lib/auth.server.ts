import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { UserService } from "../services/user.service";
import { User } from "../types";
import { prisma } from "../db/prisma.server";
import { EmailService } from "../services/email.service";
import { getClerkUserSnapshot, markCachedWelcomeEmailSent } from "./clerk-metadata.server";
import { serverCache } from "./server-cache";

/**
 * Resolves the authenticated user on the server side using the request context.
 *
 * Clerk Integration Flow:
 * 1. Extract Clerk User ID from the request context using auth().
 * 2. Lookup the user mapping in the database.
 * 3. If the user doesn't exist, automatically create the user row in the database.
 * 4. Return the database User model.
 */
export async function getAuthenticatedUser(): Promise<User> {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("Unauthorized: Missing Clerk authentication session context.");
  }

  // Strictly verify that the user exists in the database Users table
  let dbUser = await UserService.getUserByClerkId(userId);
  if (!dbUser) {
    try {
      const clerkUser = await getClerkUserSnapshot(userId);
      const email = clerkUser?.email || "";
      if (email) {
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
            created_at: userByEmail.created_at.toISOString(),
          };
          serverCache.set(`user:clerk:${userId}`, dbUser, 300);
        } else {
          dbUser = await UserService.createUser({ clerk_user_id: userId, email });
          serverCache.set(`user:clerk:${userId}`, dbUser, 300);
        }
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

  return dbUser;
}

/**
 * Resolves the authenticated user on the server side during onboarding,
 * automatically creating the user row in the database if they are newly signed up on Clerk.
 */
export async function resolveOrCreateUserDuringOnboarding(): Promise<User> {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("Unauthorized: Missing Clerk authentication session context.");
  }

  // Fetch Clerk snapshot and DB user in parallel
  const [clerkUser, existingDbUser] = await Promise.all([
    getClerkUserSnapshot(userId),
    UserService.getUserByClerkId(userId),
  ]);

  const email = clerkUser?.email || existingDbUser?.email || "";

  if (!email) {
    throw new Error("Conflict: A verified email address must exist in Clerk to complete sign up.");
  }

  let dbUser: User | null = existingDbUser;
  if (!dbUser) {
    console.log(`[Clerk Auth Sync] Registering new Clerk user during onboarding: ${userId}`);

    // Check if user already exists by email (e.g. from invite or prior registration)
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
        created_at: userByEmail.created_at.toISOString(),
      };
      serverCache.set(`user:clerk:${userId}`, dbUser, 300);
    } else {
      dbUser = await UserService.createUser({ clerk_user_id: userId, email });
      serverCache.set(`user:clerk:${userId}`, dbUser, 300);
    }

    // Trigger welcome email via Resend if not already sent
    if (clerkUser && !clerkUser.privateMetadata?.welcome_email_sent) {
      try {
        const client = clerkClient();
        const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ");
        await EmailService.sendWelcomeEmail(email, name || undefined);
        await client.users.updateUserMetadata(userId, {
          privateMetadata: { welcome_email_sent: true },
        });
        markCachedWelcomeEmailSent(userId);
      } catch (emailErr) {
        console.error(`[Clerk Auth Sync] Error sending welcome email to ${email}:`, emailErr);
      }
    }
  } else if (!dbUser.email) {
    // Sync email in database if it was somehow missing
    const updated = await prisma.user.update({
      where: { id: dbUser.id },
      data: { email },
    });
    dbUser = {
      id: updated.id,
      clerk_user_id: updated.clerk_user_id,
      email: updated.email,
      created_at: updated.created_at.toISOString(),
    };

    // Update cache
    serverCache.set(`user:clerk:${updated.clerk_user_id}`, dbUser, 300);
  }

  if (!dbUser) {
    throw new Error("Internal Server Error: Failed to resolve database user.");
  }

  return dbUser;
}
