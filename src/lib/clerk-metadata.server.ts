import { clerkClient } from "@clerk/tanstack-react-start/server";
import { serverCache } from "./server-cache";

export interface CachedClerkUserSnapshot {
  email: string;
  firstName: string | null;
  lastName: string | null;
  username?: string | null;
  imageUrl?: string | null;
  publicMetadata: Record<string, any>;
  privateMetadata: Record<string, any>;
  unsafeMetadata: Record<string, any>;
}

const CLERK_USER_TTL_SECONDS = 30;
const CLERK_META_BACKUP_TTL_SECONDS = 1800;

const inFlightUserFetches = new Map<string, Promise<CachedClerkUserSnapshot | null>>();

function getPrimaryEmail(clerkUser: any): string {
  return (
    clerkUser.emailAddresses?.find((e: any) => e.id === clerkUser.primaryEmailAddressId)
      ?.emailAddress ||
    clerkUser.emailAddresses?.[0]?.emailAddress ||
    ""
  );
}

function toSnapshot(clerkUser: any): CachedClerkUserSnapshot {
  return {
    email: getPrimaryEmail(clerkUser),
    firstName: clerkUser.firstName ?? null,
    lastName: clerkUser.lastName ?? null,
    username: clerkUser.username ?? null,
    imageUrl: clerkUser.imageUrl ?? null,
    publicMetadata: { ...(clerkUser.publicMetadata || {}) },
    privateMetadata: { ...(clerkUser.privateMetadata || {}) },
    unsafeMetadata: { ...(clerkUser.unsafeMetadata || {}) },
  };
}

/**
 * Fetches Clerk user details with short-lived caching, concurrent request deduplication,
 * and a metadata backup cache to survive transient Clerk API errors without resetting role state.
 */
export async function getClerkUserSnapshot(
  userId: string,
): Promise<CachedClerkUserSnapshot | null> {
  const userCacheKey = `clerk:user:${userId}`;
  const metaBackupKey = `clerk:meta:${userId}`;

  const cachedUser = serverCache.get<CachedClerkUserSnapshot>(userCacheKey);
  if (cachedUser) {
    return cachedUser;
  }

  const existingInFlight = inFlightUserFetches.get(userId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const fetchPromise = (async (): Promise<CachedClerkUserSnapshot | null> => {
    try {
      const client = clerkClient();
      const clerkUser = await client.users.getUser(userId);
      const snapshot = toSnapshot(clerkUser);

      // Preserve any fresher local metadata keys written right before Clerk read propagation
      const backupMeta = serverCache.get<Record<string, any>>(metaBackupKey);
      if (backupMeta && backupMeta._updatedAt && backupMeta._updatedAt > Date.now() - 10_000) {
        const { _updatedAt, ...cleanBackup } = backupMeta;
        snapshot.publicMetadata = {
          ...snapshot.publicMetadata,
          ...cleanBackup,
        };
      }

      serverCache.set(userCacheKey, snapshot, CLERK_USER_TTL_SECONDS);
      const { _updatedAt: _, ...snapshotMeta } = snapshot.publicMetadata;
      serverCache.set(metaBackupKey, snapshotMeta, CLERK_META_BACKUP_TTL_SECONDS);
      return snapshot;
    } catch (err) {
      console.error("[getClerkUserSnapshot] Clerk getUser error:", err);
      const backupMeta = serverCache.get<Record<string, any>>(metaBackupKey);
      if (backupMeta) {
        const { _updatedAt, ...cleanBackup } = backupMeta;
        return {
          email: "",
          firstName: null,
          lastName: null,
          publicMetadata: cleanBackup,
          privateMetadata: {},
          unsafeMetadata: {},
        };
      }
      return null;
    } finally {
      inFlightUserFetches.delete(userId);
    }
  })();

  inFlightUserFetches.set(userId, fetchPromise);
  return fetchPromise;
}

/**
 * Merges new keys into Clerk publicMetadata with retry and synchronizes local server caches
 * so subsequent onboarding checks immediately observe the updated role/status.
 */
export async function updateClerkPublicMetadata(
  userId: string,
  patch: Record<string, any>,
): Promise<Record<string, any>> {
  const client = clerkClient();
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const updated = await client.users.updateUserMetadata(userId, {
        publicMetadata: patch,
      });
      const mergedPublicMeta = {
        ...((updated?.publicMetadata as Record<string, any>) || {}),
        ...patch,
      };
      syncCachedClerkPublicMetadata(userId, mergedPublicMeta);
      return mergedPublicMeta;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Failed to persist account metadata in Clerk.");
}

export function syncCachedClerkPublicMetadata(
  userId: string,
  publicMetadataPatch: Record<string, any>,
): void {
  const userCacheKey = `clerk:user:${userId}`;
  const metaBackupKey = `clerk:meta:${userId}`;

  const existingMeta = serverCache.get<Record<string, any>>(metaBackupKey) || {};
  const mergedMeta = {
    ...existingMeta,
    ...publicMetadataPatch,
    _updatedAt: Date.now(),
  };
  serverCache.set(metaBackupKey, mergedMeta, CLERK_META_BACKUP_TTL_SECONDS);

  const existingSnapshot = serverCache.get<CachedClerkUserSnapshot>(userCacheKey);
  if (existingSnapshot) {
    serverCache.set(
      userCacheKey,
      {
        ...existingSnapshot,
        publicMetadata: {
          ...existingSnapshot.publicMetadata,
          ...publicMetadataPatch,
        },
      },
      CLERK_USER_TTL_SECONDS,
    );
  }
}

const inFlightWelcomeEmails = new Set<string>();

export function markCachedWelcomeEmailSent(userId: string): void {
  const userCacheKey = `clerk:user:${userId}`;
  const existingSnapshot = serverCache.get<CachedClerkUserSnapshot>(userCacheKey);
  if (existingSnapshot) {
    serverCache.set(
      userCacheKey,
      {
        ...existingSnapshot,
        privateMetadata: {
          ...existingSnapshot.privateMetadata,
          welcome_email_sent: true,
        },
      },
      CLERK_USER_TTL_SECONDS,
    );
  }
}

/**
 * Dispatches the first-login welcome email and sets `welcome_email_sent` asynchronously
 * so onboarding checks and auth callbacks never block on external email/Clerk write calls.
 */
export function triggerWelcomeEmailInBackground(
  userId: string,
  email: string,
  name?: string | null,
): void {
  const dispatchedKey = `welcome:dispatched:${userId}`;
  if (!email || serverCache.has(dispatchedKey) || inFlightWelcomeEmails.has(userId)) {
    return;
  }

  inFlightWelcomeEmails.add(userId);
  serverCache.set(dispatchedKey, true, 3600);
  markCachedWelcomeEmailSent(userId);

  void (async () => {
    try {
      const { EmailService } = await import("../services/email.service");
      await EmailService.sendWelcomeEmail(email, name || undefined);
      const client = clerkClient();
      await client.users.updateUserMetadata(userId, {
        privateMetadata: { welcome_email_sent: true },
      });
      console.log(`[Welcome Email] Successfully dispatched welcome email to ${email} (${userId})`);
    } catch (err) {
      serverCache.delete(dispatchedKey);
      console.error("[Welcome Email] Background dispatch error:", err);
    } finally {
      inFlightWelcomeEmails.delete(userId);
    }
  })();
}
