import { describe, it, expect, vi, beforeEach } from "vitest";
import { serverCache } from "../src/lib/server-cache";

const mockClerkGetUser = vi.fn();
const mockClerkDeleteUser = vi.fn();
vi.mock("@clerk/tanstack-react-start/server", () => ({
  clerkClient: () => ({
    users: {
      getUser: (...args: any[]) => mockClerkGetUser(...args),
      deleteUser: (...args: any[]) => mockClerkDeleteUser(...args),
    },
  }),
}));

const mockStorageList = vi.fn();
const mockStorageRemove = vi.fn();
vi.mock("../src/db/supabase", () => ({
  getSupabaseAdmin: () => ({
    storage: {
      from: () => ({
        list: (...args: any[]) => mockStorageList(...args),
        remove: (...args: any[]) => mockStorageRemove(...args),
      }),
    },
  }),
}));

const mockTx = {
  insightComment: { deleteMany: vi.fn() },
  insightView: { deleteMany: vi.fn() },
  marketingContact: { findMany: vi.fn(), deleteMany: vi.fn() },
  marketingCampaignRecipient: { deleteMany: vi.fn() },
  marketingSuppression: { deleteMany: vi.fn() },
  activityLog: { deleteMany: vi.fn() },
  business: { deleteMany: vi.fn() },
  user: { deleteMany: vi.fn() },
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

describe("Admin Account Purge (Zero Leftovers)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverCache.clear();
    mockStorageList.mockResolvedValue({ data: [], error: null });
    mockStorageRemove.mockResolvedValue({ data: [], error: null });
    mockTx.marketingContact.findMany.mockResolvedValue([{ id: "mc_1" }]);
  });

  it("wipes Clerk user, all cascaded & non-cascaded DB tables, storage, and all server caches", async () => {
    const clerkId = "user_purge_123";
    const dbUserId = "11111111-1111-4111-8111-111111111111";
    const bizId = "22222222-2222-4222-8222-222222222222";

    mockClerkGetUser.mockResolvedValueOnce({
      id: clerkId,
      primaryEmailAddressId: "ea_1",
      emailAddresses: [{ id: "ea_1", emailAddress: "Founder@Acme.com" }],
    });
    mockClerkDeleteUser.mockResolvedValueOnce({});
    mockUserFindFirst.mockResolvedValueOnce({
      id: dbUserId,
      clerk_user_id: clerkId,
      email: "founder@acme.com",
      businesses: [
        {
          id: bizId,
          company_name: "Acme Corp",
          contact_email: "ops@acme.com",
          opportunities: [{ id: "opp_1" }],
          questions: [{ id: "q_1" }],
          knowledge_insights: [{ id: "k_1" }],
        },
      ],
    });

    mockStorageList.mockImplementation(async (prefix: string) => {
      if (prefix === `logos/${bizId}`) {
        return { data: [{ id: "file_1", name: "logo.png" }], error: null };
      }
      return { data: [], error: null };
    });

    // Populate caches that previously stayed stale after deletion
    serverCache.set(`user:clerk:${clerkId}`, { id: dbUserId }, 300);
    serverCache.set(`user:clerk-name-checked:${clerkId}`, true, 300);
    serverCache.set(`clerk:user:${clerkId}`, { email: "founder@acme.com" }, 30);
    serverCache.set(`clerk:meta:${clerkId}`, { role_selected: true, profile_type: "business" }, 1800);
    serverCache.set(`onboarding:status:${clerkId}`, { hasChosenRole: true }, 15);
    serverCache.set(`welcome:dispatched:${clerkId}`, true, 3600);
    serverCache.set(`business:owner:${dbUserId}`, { id: bizId }, 300);
    serverCache.set(`business:user-ids:${dbUserId}`, [bizId], 300);
    serverCache.set(`business:owner-email-fallback:${dbUserId}`, { id: bizId }, 300);
    serverCache.set(`business:id:${bizId}`, { id: bizId }, 300);
    serverCache.set(`opportunity:id:opp_1`, { id: "opp_1" }, 300);
    serverCache.set(`notifications:user:${dbUserId}`, [], 15);

    const { purgeUserAccountFromSystem } = await import("../src/lib/admin-purge.server");
    const res = await purgeUserAccountFromSystem({ id: dbUserId, clerk_user_id: clerkId });

    expect(res).toEqual({
      success: true,
      deletedUserId: dbUserId,
      deletedBusinessIds: [bizId],
    });

    // Clerk deletion ran
    expect(mockClerkDeleteUser).toHaveBeenCalledWith(clerkId);

    // Storage cleanup ran
    expect(mockStorageRemove).toHaveBeenCalledWith([`logos/${bizId}/logo.png`]);

    // Non-cascaded tables wiped
    expect(mockTx.insightComment.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.insightView.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.marketingCampaignRecipient.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.marketingContact.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["mc_1"] } },
    });
    expect(mockTx.marketingSuppression.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.activityLog.deleteMany).toHaveBeenCalledTimes(1);

    // Core relational tables wiped
    expect(mockTx.business.deleteMany).toHaveBeenCalledWith({
      where: { owner_user_id: dbUserId },
    });
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ id: dbUserId }, { clerk_user_id: clerkId }] },
    });

    // Every cached key cleared
    expect(serverCache.has(`clerk:meta:${clerkId}`)).toBe(false);
    expect(serverCache.has(`clerk:user:${clerkId}`)).toBe(false);
    expect(serverCache.has(`onboarding:status:${clerkId}`)).toBe(false);
    expect(serverCache.has(`welcome:dispatched:${clerkId}`)).toBe(false);
    expect(serverCache.has(`user:clerk:${clerkId}`)).toBe(false);
    expect(serverCache.has(`business:owner:${dbUserId}`)).toBe(false);
    expect(serverCache.has(`business:user-ids:${dbUserId}`)).toBe(false);
    expect(serverCache.has(`business:owner-email-fallback:${dbUserId}`)).toBe(false);
    expect(serverCache.has(`business:id:${bizId}`)).toBe(false);
    expect(serverCache.has(`opportunity:id:opp_1`)).toBe(false);
    expect(serverCache.has(`notifications:user:${dbUserId}`)).toBe(false);
  });

  it("refuses to delete DB records if Clerk deletion fails with non-404 error", async () => {
    mockClerkGetUser.mockResolvedValueOnce({
      id: "user_err_1",
      primaryEmailAddressId: "ea_1",
      emailAddresses: [{ id: "ea_1", emailAddress: "user@example.com" }],
    });
    mockClerkDeleteUser.mockRejectedValueOnce(Object.assign(new Error("Clerk 500"), { status: 500 }));

    const { purgeUserAccountFromSystem } = await import("../src/lib/admin-purge.server");

    await expect(
      purgeUserAccountFromSystem({ id: "user_err_1", clerk_user_id: "user_err_1" }),
    ).rejects.toThrow("Failed to delete user from Clerk");

    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });

  it("continues Postgres wipe when Clerk returns genuine 404 already-deleted", async () => {
    mockClerkGetUser.mockRejectedValueOnce({
      status: 404,
      errors: [{ code: "resource_not_found" }],
    });
    mockUserFindFirst.mockResolvedValueOnce(null);

    const { purgeUserAccountFromSystem } = await import("../src/lib/admin-purge.server");
    const res = await purgeUserAccountFromSystem({ id: "user_gone", clerk_user_id: "user_gone" });

    expect(res.success).toBe(true);
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
      where: { clerk_user_id: "user_gone" },
    });
  });

  it("blocks deleting the Super Admin account", async () => {
    mockClerkGetUser.mockResolvedValueOnce({
      id: "user_super",
      primaryEmailAddressId: "ea_super",
      emailAddresses: [{ id: "ea_super", emailAddress: "nexorembws@gmail.com" }],
    });

    const { purgeUserAccountFromSystem } = await import("../src/lib/admin-purge.server");

    await expect(
      purgeUserAccountFromSystem({ id: "user_super", clerk_user_id: "user_super" }),
    ).rejects.toThrow("Super Admin account cannot be deleted");

    expect(mockClerkDeleteUser).not.toHaveBeenCalled();
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });
});
