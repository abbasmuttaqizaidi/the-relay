import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { QuestionService } from "../services/question.service";
import { z } from "zod";

const getQuestionByIdSchema = z.object({
  question_id: z.string().min(1, "Identifier is required"),
});

export const getQuestionById = createServerFn({ method: "GET" })
  .inputValidator(getQuestionByIdSchema)
  .handler(async ({ data }) => {
    const question = await QuestionService.getQuestionById(data.question_id);
    if (!question) {
      throw new Error("Question not found");
    }

    try {
      setResponseHeader(
        "Cache-Control",
        "public, max-age=0, s-maxage=120, stale-while-revalidate=600",
      );
    } catch (_) {}

    return question;
  });

export type GetQuestionByIdFn = typeof getQuestionById;
