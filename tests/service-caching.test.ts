import { beforeEach, describe, expect, it, vi } from "vitest";
import { serverCache } from "../src/lib/server-cache";

const mockFindManyBusiness = vi.fn();
const mockCountBusiness = vi.fn();
const mockFindManyOpp = vi.fn();
const mockCreateOpp = vi.fn();
const mockFindManyQuestions = vi.fn();
const mockFindManyKnowledge = vi.fn();

vi.mock("../src/db/prisma.server", () => ({
  prisma: {
    business: {
      findMany: mockFindManyBusiness,
      count: mockCountBusiness,
    },
    opportunity: {
      findMany: mockFindManyOpp,
      create: mockCreateOpp,
    },
    question: {
      findMany: mockFindManyQuestions,
    },
    knowledgeInsight: {
      findMany: mockFindManyKnowledge,
    },
  },
}));

describe("Service-Layer Cache Hit & Invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverCache.clear();
  });

  it("caches negative getBusinessByOwner and positive getUserBusinessIds lookups, then clears on invalidateBusinessCache", async () => {
    mockFindManyBusiness.mockResolvedValue([]);

    const { BusinessService } = await import("../src/services/business.service");

    const first = await BusinessService.getBusinessByOwner("user_comm_1");
    const second = await BusinessService.getBusinessByOwner("user_comm_1");
    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(mockFindManyBusiness).toHaveBeenCalledTimes(1);

    const ids1 = await BusinessService.getUserBusinessIds("user_comm_1");
    const ids2 = await BusinessService.getUserBusinessIds("user_comm_1");
    expect(ids1).toEqual([]);
    expect(ids2).toEqual([]);
    expect(mockFindManyBusiness).toHaveBeenCalledTimes(2);

    serverCache.set("onboarding:status:clerk_1", { isAuthenticated: true }, 15);
    BusinessService.invalidateBusinessCache("biz_1", "user_comm_1");

    expect(serverCache.has("business:owner:user_comm_1")).toBe(false);
    expect(serverCache.has("business:user-ids:user_comm_1")).toBe(false);
    expect(serverCache.has("onboarding:status:clerk_1")).toBe(false);
  });

  it("caches OpportunityService.listActive, QuestionService.getQuestions, and KnowledgeService.getKnowledgeInsights", async () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    mockFindManyOpp.mockResolvedValue([
      {
        id: "opp_1",
        business_id: "biz_1",
        opportunity_number: "RY-9999",
        title: "Strategic Partnership",
        description: "Test description",
        category: "partnership",
        industry: "SaaS",
        location: "Remote",
        offer_text: "20% rev share",
        status: "active",
        hide_company_name: false,
        promotion_status: "none",
        expires_at: null,
        created_at: now,
        updated_at: now,
        business: {
          id: "biz_1",
          owner_user_id: "user_1",
          company_name: "Acme SaaS",
          website: "https://acme.example.com",
          industry: "SaaS",
          description: null,
          linkedin_url: null,
          logo_url: null,
          hq_location: null,
          founded_year: null,
          company_size: null,
          company_type: null,
          funding_stage: null,
          twitter_url: null,
          contact_email: null,
          phone_number: null,
          status: "approved",
          website_verified: true,
          website_verified_at: null,
          website_verified_domain: null,
          created_at: now,
          updated_at: now,
        },
        _count: { interests: 2 },
      },
    ]);

    mockFindManyQuestions.mockResolvedValue([
      {
        id: "q_1",
        business_id: "biz_1",
        title: "How to scale channel partners?",
        slug: "how-to-scale-channel-partners",
        description: "Looking for proven B2B playbooks.",
        topic: "Partnerships",
        desired_perspective: null,
        status: "open",
        context_content_json: null,
        views: 10,
        created_at: now,
        updated_at: now,
        business: { id: "biz_1", company_name: "Acme SaaS", status: "approved", industry: "SaaS" },
        _count: { perspectives: 1 },
      },
    ]);

    mockFindManyKnowledge.mockResolvedValue([
      {
        id: "k_1",
        business_id: "biz_1",
        title: "Reciprocal Referral Playbook",
        slug: "reciprocal-referral-playbook",
        content: "A structured guide.",
        content_json: null,
        topic: "Partnerships",
        based_on: null,
        status: "published",
        views: 15,
        created_at: now,
        updated_at: now,
        published_at: now,
        business: { id: "biz_1", company_name: "Acme SaaS", status: "approved", industry: "SaaS" },
      },
    ]);

    const { OpportunityService } = await import("../src/services/opportunity.service");
    const { QuestionService } = await import("../src/services/question.service");
    const { KnowledgeService } = await import("../src/services/knowledge.service");

    await Promise.all([
      OpportunityService.listActive({}),
      OpportunityService.listActive({}),
      QuestionService.getQuestions({}),
      QuestionService.getQuestions({}),
      KnowledgeService.getKnowledgeInsights({}),
      KnowledgeService.getKnowledgeInsights({}),
    ]);

    expect(mockFindManyOpp).toHaveBeenCalledTimes(1);
    expect(mockFindManyQuestions).toHaveBeenCalledTimes(1);
    expect(mockFindManyKnowledge).toHaveBeenCalledTimes(1);

    OpportunityService.invalidateOpportunityCaches("opp_1");
    QuestionService.invalidateCaches();
    KnowledgeService.invalidateCaches();

    await OpportunityService.listActive({});
    await QuestionService.getQuestions({});
    await KnowledgeService.getKnowledgeInsights({});

    expect(mockFindManyOpp).toHaveBeenCalledTimes(2);
    expect(mockFindManyQuestions).toHaveBeenCalledTimes(2);
    expect(mockFindManyKnowledge).toHaveBeenCalledTimes(2);
  });
});
