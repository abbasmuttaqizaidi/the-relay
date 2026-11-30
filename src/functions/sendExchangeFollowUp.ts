import { createServerFn } from "@tanstack/react-start";
import { getAuthenticatedUser } from "../lib/auth.server";
import { BusinessService } from "../services/business.service";
import { ExchangeService } from "../services/exchange.service";
import { InterestService } from "../services/interest.service";
import { sendFollowUpSchema } from "../validators";

export const sendExchangeFollowUp = createServerFn({ method: "POST" })
  .inputValidator(sendFollowUpSchema)
  .handler(async ({ data }) => {
    const user = await getAuthenticatedUser();
    const business = await BusinessService.getBusinessByOwner(user.id);
    if (!business) {
      throw new Error("You must register a business profile first.");
    }
    const result = await ExchangeService.sendFollowUp(data.interest_id, business.id);
    InterestService.invalidateCaches();
    return result;
  });
