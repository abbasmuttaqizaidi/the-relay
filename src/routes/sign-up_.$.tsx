import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/sign-up_/$")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ params, search }) => {
    const splat = (params as any)?._splat;
    throw redirect({
      to: splat ? (`/signup/${splat}` as any) : "/signup",
      search,
      replace: true,
    });
  },
  component: () => null,
});
