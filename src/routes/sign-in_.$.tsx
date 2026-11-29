import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/sign-in_/$")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ params, search }) => {
    const splat = (params as any)?._splat;
    throw redirect({
      to: splat ? (`/login/${splat}` as any) : "/login",
      search,
      replace: true,
    });
  },
  component: () => null,
});
