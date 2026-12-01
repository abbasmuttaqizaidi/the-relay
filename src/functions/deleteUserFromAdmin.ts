import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { verifyAdminSession } from "../lib/admin-auth.server";
import { purgeUserAccountFromSystem } from "../lib/admin-purge.server";

const deleteUserSchema = z.object({
  id: z.string(),
  clerk_user_id: z.string(),
});

export const deleteUserFromAdmin = createServerFn({ method: "POST" })
  .inputValidator(deleteUserSchema)
  .handler(async ({ data }) => {
    // 1. Authenticate caller using secure HMAC session token
    const headers = getRequestHeaders();
    const cookieHeader = headers.get("cookie") || "";

    if (!verifyAdminSession(cookieHeader)) {
      throw new Error("Forbidden: Only the super admin can perform this action.");
    }

    return await purgeUserAccountFromSystem({
      id: data.id,
      clerk_user_id: data.clerk_user_id,
    });
  });

export type DeleteUserFromAdminFn = typeof deleteUserFromAdmin;
