import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { verifyAdminSession } from "../lib/admin-auth.server";
import { reverseUserToCommunityAccount } from "../lib/admin-reverse.server";

const reverseUserSchema = z.object({
  id: z.string().min(1),
  clerk_user_id: z.string().min(1),
});

export const reverseUserToCommunityFromAdmin = createServerFn({ method: "POST" })
  .inputValidator(reverseUserSchema)
  .handler(async ({ data }) => {
    const headers = getRequestHeaders();
    const cookieHeader = headers.get("cookie") || "";

    if (!verifyAdminSession(cookieHeader)) {
      throw new Error("Forbidden: Only the super admin can perform this action.");
    }

    return await reverseUserToCommunityAccount({
      id: data.id,
      clerk_user_id: data.clerk_user_id,
    });
  });

export type ReverseUserToCommunityFromAdminFn = typeof reverseUserToCommunityFromAdmin;
