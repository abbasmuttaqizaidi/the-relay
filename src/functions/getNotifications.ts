import { createServerFn } from "@tanstack/react-start";
import { getAuthenticatedUser } from "../lib/auth.server";
import { NotificationService } from "../services/notification.service";

export const getNotifications = createServerFn({ method: "GET" })
  .handler(async () => {
    try {
      const user = await getAuthenticatedUser();
      const list = await NotificationService.listNotificationsForUser(user.id);
      return {
        userId: user.id,
        notifications: list,
      };
    } catch (err: any) {
      console.error("[getNotifications Server ERROR] Failed to fetch notifications:", err.message || err);
      return { userId: "", notifications: [] };
    }
  });
export type GetNotificationsFn = typeof getNotifications;
