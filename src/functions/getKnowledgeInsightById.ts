import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders, setResponseHeader } from "@tanstack/react-start/server";
import { KnowledgeService } from "../services/knowledge.service";
import { getAuthenticatedUser } from "../lib/auth.server";
import { BusinessService } from "../services/business.service";
import { verifyAdminSession } from "../lib/admin-auth.server";
import { z } from "zod";

const getKnowledgeInsightByIdSchema = z.object({
  id: z.string().min(1, "Identifier is required"),
});

export const getKnowledgeInsightById = createServerFn({ method: "GET" })
  .inputValidator(getKnowledgeInsightByIdSchema)
  .handler(async ({ data }) => {
    const insight = await KnowledgeService.getKnowledgeInsightById(data.id);
    if (!insight) {
      throw new Error("Knowledge insight not found");
    }

    // Public access allows reading published articles.
    // Unpublished or archived articles are restricted to the author business owner or admin only.
    if (insight.status !== "published") {
      let isAllowed = false;
      try {
        const headers = getRequestHeaders();
        const cookieHeader = headers.get("cookie") || "";
        if (verifyAdminSession(cookieHeader)) {
          isAllowed = true;
        }
      } catch {
        // Not admin
      }

      if (!isAllowed) {
        try {
          const user = await getAuthenticatedUser();
          const business = await BusinessService.getBusinessByOwner(user.id);
          if (business && business.id === insight.business_id) {
            isAllowed = true;
          }
        } catch {
          isAllowed = false;
        }
      }

      if (!isAllowed) {
        throw new Error("Knowledge insight not found");
      }
    }

    try {
      setResponseHeader(
        "Cache-Control",
        insight.status === "published"
          ? "public, max-age=0, s-maxage=300, stale-while-revalidate=900"
          : "private, no-store",
      );
    } catch (_) {}

    return insight;
  });

export type GetKnowledgeInsightByIdFn = typeof getKnowledgeInsightById;
