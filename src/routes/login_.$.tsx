import { createFileRoute } from "@tanstack/react-router";
import { SignInPage } from "./login";

export const Route = createFileRoute("/login_/$")({
  validateSearch: (search: Record<string, unknown>) => search,
  head: () => ({
    meta: [
      { title: "Sign In — The Relay" },
      {
        name: "description",
        content:
          "Sign in to your confidential opportunity dealroom, active bilateral negotiations, and verified business network on The Relay.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SignInPage,
});
