import { createFileRoute } from "@tanstack/react-router";
import { SignUpPage } from "./signup";

export const Route = createFileRoute("/signup_/$")({
  validateSearch: (search: Record<string, unknown>) => search,
  head: () => ({
    meta: [
      { title: "Apply for Access — The Relay" },
      {
        name: "description",
        content:
          "Trade commercial value without cold outreach. Apply for institutional membership on The Relay.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SignUpPage,
});
