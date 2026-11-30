import { createServerFn } from "@tanstack/react-start";
import { auth } from "@clerk/tanstack-react-start/server";
import { acceptLegalAcknowledgementSchema } from "../validators";
import { updateClerkPublicMetadata } from "../lib/clerk-metadata.server";
import { serverCache } from "../lib/server-cache";

export const acceptLegalAcknowledgement = createServerFn({ method: "POST" })
  .inputValidator(acceptLegalAcknowledgementSchema)
  .handler(async ({ data }) => {
    const { userId } = await auth();
    if (!userId) {
      return { success: false, error: "Unauthorized" };
    }

    try {
      await updateClerkPublicMetadata(userId, {
        legal_ack_accepted: true,
        legal_ack_accepted_at: new Date().toISOString(),
        marketing_consent: data?.marketingConsent ?? false,
        marketing_consent_updated_at: new Date().toISOString(),
      });
      serverCache.delete(`onboarding:status:${userId}`);
      return { success: true };
    } catch (err: any) {
      console.error("[acceptLegalAcknowledgement] Error saving legal acknowledgement:", err);
      return { success: false, error: err.message };
    }
  });

export type AcceptLegalAcknowledgementFn = typeof acceptLegalAcknowledgement;
