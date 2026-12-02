import { prisma } from "../db/prisma.server";
import {
  KnowledgeInsight,
  CreateKnowledgeInsightDTO,
  UpdateKnowledgeInsightDTO,
  ListKnowledgeInsightsFilters,
} from "../types";
import { submitToIndexNow } from "../lib/indexnow.server";
import { SITE_URL } from "../lib/seo";
import { generateUniqueKnowledgeSlug, isUUID } from "../lib/slug";
import { serverCache } from "../lib/server-cache";

const SAFE_LIST_BUSINESS_SELECT = {
  id: true,
  company_name: true,
  industry: true,
  logo_url: true,
  hq_location: true,
  status: true,
  website: true,
  website_verified: true,
  founded_year: true,
  company_size: true,
  company_type: true,
};

const SAFE_BUSINESS_SELECT = {
  ...SAFE_LIST_BUSINESS_SELECT,
  description: true,
};

export class KnowledgeService {
  static invalidateCaches(): void {
    serverCache.deleteByPrefix("knowledge:list:");
    serverCache.deleteByPrefix("knowledge:item:");
  }

  /**
   * Publishes a new Knowledge Insight.
   * ONLY approved businesses can publish Knowledge Insights.
   */
  static async createKnowledgeInsight(
    dto: CreateKnowledgeInsightDTO,
  ): Promise<KnowledgeInsight> {
    try {
      // 1. Verify business is approved
      const business = await prisma.business.findUnique({
        where: { id: dto.business_id },
      });

      if (!business) {
        throw new Error("Business not found");
      }

      if (business.status !== "approved") {
        throw new Error(
          `Forbidden: Your business profile is "${business.status}". Only approved businesses can publish Knowledge Insights.`,
        );
      }

      // 2. Generate unique SEO slug
      const slug = await generateUniqueKnowledgeSlug(dto.title);

      // 3. Create Knowledge Insight in database
      const status = dto.status || "published";
      const insight = await prisma.knowledgeInsight.create({
        data: {
          business_id: dto.business_id,
          title: dto.title.trim(),
          slug,
          content: dto.content.trim(),
          content_json: dto.content_json || null,
          topic: dto.topic,
          based_on: dto.based_on || null,
          status,
          published_at: status === "published" ? new Date() : null,
        },
        include: {
          business: {
            select: SAFE_BUSINESS_SELECT,
          },
        },
      });

      // 3. Log activity
      try {
        await prisma.activityLog.create({
          data: {
            action: "knowledge_insight_created",
            details: JSON.stringify({
              knowledge_insight_id: insight.id,
              business_id: dto.business_id,
              title: insight.title,
            }),
          },
        });
      } catch (logErr) {
        console.warn(
          "[KnowledgeService.createKnowledgeInsight] Failed to log activity:",
          logErr,
        );
      }

      // 4. Notify search engines via IndexNow asynchronously if published
      if (insight.status === "published") {
        submitToIndexNow(`${SITE_URL}/insights/knowledge/${insight.slug || insight.id}`).catch((err) => {
          console.warn(
            "[KnowledgeService.createKnowledgeInsight] IndexNow notification failed:",
            err
          );
        });
      }

      KnowledgeService.invalidateCaches();
      return KnowledgeService.mapInsightModel(insight);
    } catch (error: any) {
      console.error(
        "[KnowledgeService.createKnowledgeInsight] Error:",
        error,
      );
      throw new Error(error.message || "Failed to publish insight");
    }
  }

  /**
   * Lists Knowledge Insights with optional topic and search query.
   * Always sorted newest first (no engagement or trending algorithms).
   */
  static async getKnowledgeInsights(
    filters?: ListKnowledgeInsightsFilters,
  ): Promise<KnowledgeInsight[]> {
    const cacheKey = `knowledge:list:${JSON.stringify({
      status: filters?.status || "published",
      topic: filters?.topic || "All",
      business_id: filters?.business_id || "",
      search: filters?.search?.trim() || "",
      sortBy: filters?.sortBy || "newest",
      limit: filters?.limit ?? 100,
      offset: filters?.offset ?? 0,
    })}`;

    return await serverCache.getOrSet(cacheKey, 300, async () => {
      try {
        const where: any = {};

        // Filter by status (default is 'published'; 'archived' is hidden from normal list)
        if (filters?.status && filters.status !== "all") {
          where.status = filters.status;
        } else if (!filters?.status) {
          where.status = "published";
        }

        // Topic filter
        if (filters?.topic && filters.topic !== "All") {
          where.topic = filters.topic;
        }

        // Specific business filter
        if (filters?.business_id) {
          where.business_id = filters.business_id;
        }

        // Keyword search across title, content, topic, and company name
        if (filters?.search && filters.search.trim()) {
          const query = filters.search.trim();
          where.OR = [
            { title: { contains: query, mode: "insensitive" } },
            { content: { contains: query, mode: "insensitive" } },
            { topic: { contains: query, mode: "insensitive" } },
            { business: { company_name: { contains: query, mode: "insensitive" } } },
          ];
        }

        const orderBy =
          filters?.sortBy === "perspectives"
            ? [
                { views: "desc" as const },
                { created_at: "desc" as const },
              ]
            : { created_at: "desc" as const };

        const insights = await prisma.knowledgeInsight.findMany({
          where,
          select: {
            id: true,
            business_id: true,
            title: true,
            slug: true,
            content: true,
            topic: true,
            based_on: true,
            status: true,
            views: true,
            created_at: true,
            updated_at: true,
            published_at: true,
            business: {
              select: SAFE_LIST_BUSINESS_SELECT,
            },
          },
          orderBy,
          take: filters?.limit ?? 100,
          skip: filters?.offset ?? 0,
        });

        return insights.map(KnowledgeService.mapInsightModel);
      } catch (error: any) {
        console.error(
          "[KnowledgeService.getKnowledgeInsights] Error:",
          error,
        );
        throw new Error(error.message || "Failed to load knowledge insights");
      }
    });
  }

  /**
   * Retrieves a single Knowledge Insight by ID or slug.
   */
  static async getKnowledgeInsightById(identifier: string): Promise<KnowledgeInsight> {
    const cleanIdentifier = (identifier || "").trim();
    return await serverCache.getOrSet(`knowledge:item:${cleanIdentifier}`, 300, async () => {
      try {
        const isIdentifierUUID = isUUID(cleanIdentifier);
        const insight = await prisma.knowledgeInsight.findFirst({
          where: isIdentifierUUID
            ? { OR: [{ id: cleanIdentifier }, { slug: cleanIdentifier }] }
            : { slug: cleanIdentifier },
          include: {
            business: {
              select: SAFE_BUSINESS_SELECT,
            },
          },
        });

        if (!insight) {
          throw new Error("Knowledge insight not found");
        }

        return KnowledgeService.mapInsightModel(insight);
      } catch (error: any) {
        console.error(
          "[KnowledgeService.getKnowledgeInsightById] Error:",
          error,
        );
        throw new Error(error.message || "Failed to get knowledge insight");
      }
    });
  }

  /**
   * Updates an existing Knowledge Insight.
   * Only the author business can update their insight.
   */
  static async updateKnowledgeInsight(
    dto: UpdateKnowledgeInsightDTO,
  ): Promise<KnowledgeInsight> {
    try {
      const existing = await prisma.knowledgeInsight.findUnique({
        where: { id: dto.knowledge_insight_id },
      });

      if (!existing) {
        throw new Error("Knowledge insight not found");
      }

      if (existing.business_id !== dto.business_id) {
        throw new Error("Forbidden: You can only edit your own insights.");
      }

      const updateData: any = {};
      if (dto.title !== undefined) updateData.title = dto.title.trim();
      if (dto.content !== undefined) updateData.content = dto.content.trim();
      if (dto.content_json !== undefined) updateData.content_json = dto.content_json || null;
      if (dto.topic !== undefined) updateData.topic = dto.topic;
      if (dto.based_on !== undefined) updateData.based_on = dto.based_on || null;
      if (dto.status !== undefined) {
        updateData.status = dto.status;
        if (dto.status === "published" && existing.status !== "published") {
          updateData.published_at = new Date();
        }
      }

      const updated = await prisma.knowledgeInsight.update({
        where: { id: dto.knowledge_insight_id },
        data: updateData,
        include: {
          business: {
            select: SAFE_BUSINESS_SELECT,
          },
        },
      });

      // Log activity
      try {
        await prisma.activityLog.create({
          data: {
            action: "knowledge_insight_updated",
            details: JSON.stringify({
              knowledge_insight_id: updated.id,
              business_id: dto.business_id,
            }),
          },
        });
      } catch (logErr) {
        console.warn(
          "[KnowledgeService.updateKnowledgeInsight] Failed to log activity:",
          logErr,
        );
      }

      // Notify search engines via IndexNow asynchronously if published
      if (updated.status === "published") {
        submitToIndexNow(`${SITE_URL}/insights/knowledge/${updated.id}`).catch((err) => {
          console.warn(
            "[KnowledgeService.updateKnowledgeInsight] IndexNow notification failed:",
            err,
          );
        });
      }

      KnowledgeService.invalidateCaches();
      return KnowledgeService.mapInsightModel(updated);
    } catch (error: any) {
      console.error(
        "[KnowledgeService.updateKnowledgeInsight] Error:",
        error,
      );
      throw new Error(error.message || "Failed to update insight");
    }
  }

  /**
   * Archives a Knowledge Insight.
   * Remains in database but hidden from normal listing.
   * Only author business can archive.
   */
  static async archiveKnowledgeInsight(
    id: string,
    business_id: string,
  ): Promise<KnowledgeInsight> {
    try {
      const existing = await prisma.knowledgeInsight.findUnique({
        where: { id },
      });

      if (!existing) {
        throw new Error("Knowledge insight not found");
      }

      if (existing.business_id !== business_id) {
        throw new Error("Forbidden: You can only archive your own insights.");
      }

      const archived = await prisma.knowledgeInsight.update({
        where: { id },
        data: { status: "archived" },
        include: {
          business: {
            select: SAFE_BUSINESS_SELECT,
          },
        },
      });

      // Log activity
      try {
        await prisma.activityLog.create({
          data: {
            action: "knowledge_insight_archived",
            details: JSON.stringify({
              knowledge_insight_id: id,
              business_id,
            }),
          },
        });
      } catch (logErr) {
        console.warn(
          "[KnowledgeService.archiveKnowledgeInsight] Failed to log activity:",
          logErr,
        );
      }

      KnowledgeService.invalidateCaches();
      return KnowledgeService.mapInsightModel(archived);
    } catch (error: any) {
      console.error(
        "[KnowledgeService.archiveKnowledgeInsight] Error:",
        error,
      );
      throw new Error(error.message || "Failed to archive insight");
    }
  }

  /**
   * Deletes a Knowledge Insight.
   * Only author business can delete.
   */
  static async deleteKnowledgeInsight(
    id: string,
    business_id: string,
  ): Promise<{ success: boolean }> {
    try {
      const existing = await prisma.knowledgeInsight.findUnique({
        where: { id },
      });

      if (!existing) {
        throw new Error("Knowledge insight not found");
      }

      if (existing.business_id !== business_id) {
        throw new Error("Forbidden: You can only delete your own insights.");
      }

      await prisma.knowledgeInsight.delete({
        where: { id },
      });

      // Log activity
      try {
        await prisma.activityLog.create({
          data: {
            action: "knowledge_insight_deleted",
            details: JSON.stringify({
              knowledge_insight_id: id,
              business_id,
            }),
          },
        });
      } catch (logErr) {
        console.warn(
          "[KnowledgeService.deleteKnowledgeInsight] Failed to log activity:",
          logErr,
        );
      }

      KnowledgeService.invalidateCaches();
      return { success: true };
    } catch (error: any) {
      console.error(
        "[KnowledgeService.deleteKnowledgeInsight] Error:",
        error,
      );
      throw new Error(error.message || "Failed to delete insight");
    }
  }

  /**
   * Formats raw Prisma model into strongly-typed KnowledgeInsight.
   */
  private static mapInsightModel(insight: any): KnowledgeInsight {
    return {
      id: insight.id,
      business_id: insight.business_id,
      title: insight.title,
      slug: insight.slug ?? null,
      content: insight.content,
      content_json: insight.content_json || null,
      topic: insight.topic,
      based_on: insight.based_on || null,
      status: insight.status,
      views: insight.views ?? 0,
      created_at:
        typeof insight.created_at === "string"
          ? insight.created_at
          : insight.created_at.toISOString(),
      updated_at:
        typeof insight.updated_at === "string"
          ? insight.updated_at
          : insight.updated_at.toISOString(),
      published_at: insight.published_at
        ? typeof insight.published_at === "string"
          ? insight.published_at
          : insight.published_at.toISOString()
        : null,
      business: insight.business
        ? {
            ...insight.business,
            created_at: "",
            updated_at: "",
          }
        : null,
    };
  }
}
