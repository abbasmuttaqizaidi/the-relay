import { describe, it, expect, vi, beforeEach } from "vitest";
import { serverCache } from "../src/lib/server-cache";

const mockUpdateClerkPublicMetadata = vi.fn();
vi.mock("../src/lib/clerk-metadata.server", () => ({
  updateClerkPublicMetadata: (...args: any[]) => mockUpdateClerkPublicMetadata(...args),
}));

const mockStorageList = vi.fn();
const mockStorageRemove = vi.fn();
const mockSupabaseRest = vi.fn();
vi.mock("../src/db/supabase", () => ({
  getSupabaseAdmin: () => ({
    from: (...args: any[]) => mockSupabaseRest(...args),
    storage: {
      from: () => ({
        list: (...args: any[]) => mockStorageList(...args),
        remove: (...args: any[]) => mockStorageRemove(...args),
      }),
    },
  }),
}));

const mockInvalidateBusinessCache = vi.fn();
vi.mock("../src/services/business.service", () => ({
  BusinessService: {
    invalidateBusinessCache: (...args: any[]) => mockInvalidateBusinessCache(...args),
  },
}));

const mockTx = {
  business: { deleteMany: vi.fn() },
  user: { update: vi.fn() },
};

const mockUserFindFirst = vi.fn();
vi.mock("../src/db/prisma.server", () => ({
  prisma: {
    user: {
      findFirst: (...args: any[]) => mockUserFindFirst(...args),
    },
    $transaction: async (cb: (tx: typeof mockTx) => Promise<any>) => cb(mockTx),
  },
}));

describe("Admin Reverse Business Profile to Community Member", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverCache.clear();
    mockStorageList.mockResolvedValue({ data: [], error: null });
    mockStorageRemove.mockResolvedValue({ data: [], error: null });
    mockUpdateClerkPublicMetadata.mockResolvedValue({});
  });

  it("reverses a business profile with no owned Business row back to community_member and clears caches", async () => {
    const clerkId = "user_rev_no_biz";
    const dbUserId = "11111111-1111-4111-8111-111111111111";

    mockUserFindFirst.mockResolvedValueOnce({
      id: dbUserId,
      clerk_user_id: clerkId,
      profile_type: "business",
      businesses: [],
    });

    serverCache.set(`user:clerk:${clerkId}`, { id: dbUserId, profile_type: "business" }, 300);
    serverCache.set(`clerk:user:${clerkId}`, { email: "member@example.com" }, 30);
    serverCache.set(`clerk:meta:${clerkId}`, { profile_type: "business" }, 1800);
    serverCache.set(`onboarding:status:${clerkId}`, { profileType: "business" }, 15);
    serverCache.set(`user:${dbUserId}`, { id: dbUserId }, 300);
    serverCache.set(`business:owner:${dbUserId}`, null, 300);

    const { reverseUserToCommunityAccount } = await import(
      "../src/lib/admin-reverse.server"
    );

    const result = await reverseUserToCommunityAccount({
      id: dbUserId,
      clerk_user_id: clerkId,
    });

    expect(result).toEqual({
      success: true,
      userId: dbUserId,
      clerkUserId: clerkId,
      profile_type: "community_member",
      removedBusinessIds: [],
    });

    expect(mockTx.business.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.user.update).toHaveBeenCalledWith({
      where: { id: dbUserId },
      data: { profile_type: "community_member" },
    });
    expect(mockUpdateClerkPublicMetadata).toHaveBeenCalledWith(clerkId, {
      role_selected: true,
      profile_type: "community_member",
      onboarding_completed: true,
    });
    expect(mockInvalidateBusinessCache).not.toHaveBeenCalled();
    expect(serverCache.get(`user:clerk:${clerkId}`)).toBeNull();
    expect(serverCache.get(`onboarding:status:${clerkId}`)).toBeNull();
    expect(serverCache.get(`user:${dbUserId}`)).toBeNull();
  });

  it("removes owned Business rows & storage assets while preserving the User record", async () => {
    const clerkId = "user_rev_with_biz";
    const dbUserId = "22222222-2222-4222-8222-222222222222";
    const bizId = "33333333-3333-4333-8333-333333333333";

    mockUserFindFirst.mockResolvedValueOnce({
      id: dbUserId,
      clerk_user_id: clerkId,
      profile_type: "business",
      businesses: [
        {
          id: bizId,
          opportunities: [{ id: "opp_rev_1" }],
        },
      ],
    });

    mockStorageList.mockImplementation(async (prefix: string) => {
      if (prefix === `logos/${bizId}`) {
        return { data: [{ id: "obj_1", name: "logo.png" }], error: null };
      }
      return { data: [], error: null };
    });

    serverCache.set(`opportunity:id:opp_rev_1`, { id: "opp_rev_1" }, 300);
    serverCache.set(`opportunities:feed`, [{ id: "opp_rev_1" }], 300);
    serverCache.set(`questions:feed`, [{ id: "q_1" }], 300);
    serverCache.set(`knowledge:feed`, [{ id: "k_1" }], 300);
    serverCache.set(`interests:user`, [{ id: "int_1" }], 300);

    const { reverseUserToCommunityAccount } = await import(
      "../src/lib/admin-reverse.server"
    );

    const result = await reverseUserToCommunityAccount({
      id: dbUserId,
      clerk_user_id: clerkId,
    });

    expect(result).toEqual({
      success: true,
      userId: dbUserId,
      clerkUserId: clerkId,
      profile_type: "community_member",
      removedBusinessIds: [bizId],
    });

    expect(mockStorageRemove).toHaveBeenCalledWith([`logos/${bizId}/logo.png`]);
    expect(mockTx.business.deleteMany).toHaveBeenCalledWith({
      where: { owner_user_id: dbUserId },
    });
    expect(mockTx.user.update).toHaveBeenCalledWith({
      where: { id: dbUserId },
      data: { profile_type: "community_member" },
    });
    expect(mockInvalidateBusinessCache).toHaveBeenCalledWith(bizId, dbUserId);
    expect(serverCache.get("opportunity:id:opp_rev_1")).toBeNull();
    expect(serverCache.get("opportunities:feed")).toBeNull();
    expect(serverCache.get("questions:feed")).toBeNull();
    expect(serverCache.get("knowledge:feed")).toBeNull();
    expect(serverCache.get("interests:user")).toBeNull();
  });

  it("throws when user record does not exist in database", async () => {
    mockUserFindFirst.mockResolvedValueOnce(null);

    const { reverseUserToCommunityAccount } = await import(
      "../src/lib/admin-reverse.server"
    );

    await expect(
      reverseUserToCommunityAccount({
        id: "missing_user",
        clerk_user_id: "user_missing",
      }),
    ).rejects.toThrow("User record not found in database.");
  });

  it("retries once on transient Prisma connectivity error and succeeds", async () => {
    const clerkId = "user_rev_retry";
    const dbUserId = "44444444-4444-4444-8444-444444444444";

    mockUserFindFirst
      .mockRejectedValueOnce(
        new Error("Can't reach database server at aws-1-ap-south-1.pooler.supabase.com"),
      )
      .mockResolvedValueOnce({
        id: dbUserId,
        clerk_user_id: clerkId,
        profile_type: "business",
        businesses: [],
      });

    const { reverseUserToCommunityAccount } = await import(
      "../src/lib/admin-reverse.server"
    );

    const result = await reverseUserToCommunityAccount({
      id: dbUserId,
      clerk_user_id: clerkId,
    });

    expect(result.profile_type).toBe("community_member");
    expect(mockUserFindFirst).toHaveBeenCalledTimes(2);
    expect(mockTx.user.update).toHaveBeenCalledWith({
      where: { id: dbUserId },
      data: { profile_type: "community_member" },
    });
  });

  it("falls back to Supabase REST API when Prisma pooler remains unreachable", async () => {
    const clerkId = "user_rev_fallback";
    const dbUserId = "55555555-5555-4555-8555-555555555555";
    const bizId = "66666666-6666-4666-8666-666666666666";

    mockUserFindFirst.mockRejectedValue(
      new Error("Can't reach database server at aws-1-ap-south-1.pooler.supabase.com"),
    );

    const updatedUsersPayloads: any[] = [];
    const deletedBusinessOwners: string[] = [];

    mockSupabaseRest.mockImplementation((table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: dbUserId, clerk_user_id: clerkId },
                error: null,
              }),
            }),
          }),
          update: (payload: any) => ({
            eq: async () => {
              updatedUsersPayloads.push(payload);
              return { error: null };
            },
          }),
        };
      }
      if (table === "businesses") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ id: bizId }],
              error: null,
            }),
          }),
          delete: () => ({
            eq: async (_col: string, val: string) => {
              deletedBusinessOwners.push(val);
              return { error: null };
            },
          }),
        };
      }
      if (table === "opportunities") {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: "opp_fb_1" }],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const { reverseUserToCommunityAccount } = await import(
      "../src/lib/admin-reverse.server"
    );

    const result = await reverseUserToCommunityAccount({
      id: dbUserId,
      clerk_user_id: clerkId,
    });

    expect(result).toEqual({
      success: true,
      userId: dbUserId,
      clerkUserId: clerkId,
      profile_type: "community_member",
      removedBusinessIds: [bizId],
    });
    expect(deletedBusinessOwners).toEqual([dbUserId]);
    expect(updatedUsersPayloads).toEqual([{ profile_type: "community_member" }]);
    expect(mockUpdateClerkPublicMetadata).toHaveBeenCalledWith(clerkId, {
      role_selected: true,
      profile_type: "community_member",
      onboarding_completed: true,
    });
  });
});
