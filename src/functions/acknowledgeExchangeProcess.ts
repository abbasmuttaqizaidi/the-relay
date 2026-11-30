import { createServerFn } from "@tanstack/react-start";
import { getAuthenticatedUser } from "../lib/auth.server";
import { BusinessService } from "../services/business.service";
import { ExchangeService } from "../services/exchange.service";
import { InterestService } from "../services/interest.service";
import { acknowledgeProcessSchema } from "../validators";

export const acknowledgeExchangeProcess = createServerFn({ method: "POST" })
  .inputValidator(acknowledgeProcessSchema)
  .handler(async ({ data }) => {
    const user = await getAuthenticatedUser();
    const business = await BusinessService.getBusinessByOwner(user.id);
    if (!business) {
      throw new Error("You must register a business profile first.");
    }
    const result = await ExchangeService.acknowledgeProcess(data.interest_id, business.id);
    InterestService.invalidateCaches();
    return result;
  });
