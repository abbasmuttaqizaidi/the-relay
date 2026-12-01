import { prisma } from "../db/prisma.server";
import { User, CreateUserDTO, UpdateCommunityProfileDTO, ProfileType } from "../types";
import { serverCache } from "../lib/server-cache";

export function isValidPlatformProfileType(value: unknown): value is ProfileType {
  return value === "business" || value === "community_member" || value === "associate";
}

export function mapUserRecord(user: any): User {
  return {
    id: user.id,
    clerk_user_id: user.clerk_user_id,
    email: user.email,
    profile_type: isValidPlatformProfileType(user.profile_type) ? user.profile_type : null,
    name: user.name || null,
    handle: user.handle || null,
    title: user.title || null,
    bio: user.bio || null,
    avatar_type: user.avatar_type || "monogram",
    avatar_url: user.avatar_url || null,
    expertise_domain: user.expertise_domain || null,
    linkedin_url: user.linkedin_url || null,
    created_at: user.created_at.toISOString(),
  };
}

const inFlightUserByClerkId = new Map<string, Promise<User | null>>();

export class UserService {
  /**
   * Creates a Phase-1 user row in the database from Clerk identity.
   * profile_type intentionally stays null until Phase-2 role selection.
   */
  static async createUser(dto: CreateUserDTO): Promise<User> {
    try {
      const user = await prisma.user.create({
        data: {
          clerk_user_id: dto.clerk_user_id,
          email: dto.email || null,
          name: dto.name || null,
          avatar_url: dto.avatar_url || null,
          avatar_type: dto.avatar_url ? "photo" : dto.avatar_type || "monogram",
          profile_type: null,
        },
      });
      const mappedUser = mapUserRecord(user);

      // Cache the new user mapping
      serverCache.set(`user:clerk:${user.clerk_user_id}`, mappedUser, 300);
      return mappedUser;
    } catch (error: any) {
      console.error("[UserService.createUser] Error:", error);
      throw new Error(`Failed to create user: ${error.message || error}`);
    }
  }

  /**
   * Retrieves an internal user by their Clerk User ID.
   * Returns null if the user does not exist.
   */
  static async getUserByClerkId(clerkUserId: string): Promise<User | null> {
    const cacheKey = `user:clerk:${clerkUserId}`;
    const cached = serverCache.get<User>(cacheKey);
    if (cached) return cached;

    const existingPromise = inFlightUserByClerkId.get(clerkUserId);
    if (existingPromise) {
      return await existingPromise;
    }

    const loader = (async () => {
      try {
        const user = await prisma.user.findUnique({
          where: { clerk_user_id: clerkUserId },
        });
        if (!user) return null;

        const mappedUser = mapUserRecord(user);
        serverCache.set(cacheKey, mappedUser, 300); // Cache for 5 minutes
        return mappedUser;
      } catch (error: any) {
        console.error("[UserService.getUserByClerkId] Error:", error);
        throw new Error(`Failed to fetch user: ${error.message || error}`);
      } finally {
        inFlightUserByClerkId.delete(clerkUserId);
      }
    })();

    inFlightUserByClerkId.set(clerkUserId, loader);
    return await loader;
  }

  /**
   * Reconciles a missing Clerk ID against an existing email-matched user, or creates a new Phase-1 user row,
   * syncing basic Clerk identity fields while preserving profile_type = null until role selection.
   */
  static async reconcileByClerkAndEmail(
    clerkUserId: string,
    email: string,
    clerkDetails?: { name?: string | null; avatar_url?: string | null },
  ): Promise<User> {
    const existingByClerk = await UserService.getUserByClerkId(clerkUserId);
    if (existingByClerk) {
      const needsIdentitySync =
        (clerkDetails?.name && !existingByClerk.name) ||
        (clerkDetails?.avatar_url && !existingByClerk.avatar_url);
      if (needsIdentitySync) {
        const updated = await prisma.user.update({
          where: { id: existingByClerk.id },
          data: {
            ...(clerkDetails?.name && !existingByClerk.name ? { name: clerkDetails.name } : {}),
            ...(clerkDetails?.avatar_url && !existingByClerk.avatar_url
              ? { avatar_url: clerkDetails.avatar_url, avatar_type: "photo" }
              : {}),
          },
        });
        const mapped = mapUserRecord(updated);
        serverCache.set(`user:clerk:${clerkUserId}`, mapped, 300);
        return mapped;
      }
      return existingByClerk;
    }

    const userByEmail = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });

    if (userByEmail) {
      const updated = await prisma.user.update({
        where: { id: userByEmail.id },
        data: {
          clerk_user_id: clerkUserId,
          ...(clerkDetails?.name && !userByEmail.name ? { name: clerkDetails.name } : {}),
          ...(clerkDetails?.avatar_url && !userByEmail.avatar_url
            ? { avatar_url: clerkDetails.avatar_url, avatar_type: "photo" }
            : {}),
        },
      });
      const mapped = mapUserRecord(updated);
      serverCache.set(`user:clerk:${clerkUserId}`, mapped, 300);
      return mapped;
    }

    try {
      return await UserService.createUser({
        clerk_user_id: clerkUserId,
        email,
        name: clerkDetails?.name || null,
        avatar_url: clerkDetails?.avatar_url || null,
      });
    } catch (createErr) {
      // Handle concurrent user provisioning race (e.g. unique constraint on clerk_user_id)
      const raceUser = await prisma.user.findUnique({
        where: { clerk_user_id: clerkUserId },
      });
      if (raceUser) {
        const mapped = mapUserRecord(raceUser);
        serverCache.set(`user:clerk:${clerkUserId}`, mapped, 300);
        return mapped;
      }
      throw createErr;
    }
  }

  /**
   * Updates a user's contributor profile for Community Member participation.
   */
  static async updateCommunityProfile(
    userId: string,
    dto: UpdateCommunityProfileDTO
  ): Promise<User> {
    try {
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, profile_type: true },
      });

      // Preserve existing business or associate profile_type; otherwise activate as community_member
      const resolvedProfileType =
        existingUser?.profile_type === "business" || existingUser?.profile_type === "associate"
          ? existingUser.profile_type
          : "community_member";

      const user = await prisma.user.update({
        where: { id: userId },
        data: {
          profile_type: resolvedProfileType,
          name: dto.name,
          handle: dto.handle.startsWith("@") ? dto.handle : `@${dto.handle}`,
          title: dto.title,
          bio: dto.bio || null,
          avatar_type: dto.avatar_type || "monogram",
          avatar_url: dto.avatar_url || null,
          expertise_domain: dto.expertise_domain || null,
          linkedin_url: dto.linkedin_url || null,
        },
      });

      const mappedUser = mapUserRecord(user);
      serverCache.delete(`user:clerk:${user.clerk_user_id}`);
      serverCache.set(`user:clerk:${user.clerk_user_id}`, mappedUser, 300);
      serverCache.delete(`onboarding:status:${user.clerk_user_id}`);
      return mappedUser;
    } catch (error: any) {
      console.error("[UserService.updateCommunityProfile] Error:", error);
      throw new Error(`Failed to update community profile: ${error.message || error}`);
    }
  }

  /**
   * Sets a user's Phase-2 platform profile_type explicitly (business | community_member | associate).
   */
  static async setProfileType(userId: string, profileType: ProfileType): Promise<User> {
    try {
      const user = await prisma.user.update({
        where: { id: userId },
        data: { profile_type: profileType },
      });

      const mappedUser = mapUserRecord(user);
      serverCache.delete(`user:clerk:${user.clerk_user_id}`);
      serverCache.set(`user:clerk:${user.clerk_user_id}`, mappedUser, 300);
      serverCache.delete(`onboarding:status:${user.clerk_user_id}`);
      return mappedUser;
    } catch (error: any) {
      console.error("[UserService.setProfileType] Error:", error);
      throw new Error(`Failed to set user profile_type: ${error.message || error}`);
    }
  }
}

