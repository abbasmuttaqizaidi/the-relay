# Clerk Authentication Integration: Block-by-Block Documentation

This guide provides a comprehensive, block-by-block explanation of how **Clerk Authentication** is integrated into **The Relay** using **TanStack Start (SSR)**, **TanStack Router**, and **Prisma ORM**.

---

## Block 1: SSR Middleware & TanStack Start Server (`src/start.ts` & `src/server.ts`)

TanStack Start handles server-side rendering and API/RPC server functions via Nitro/H3.

### Implementation
- `src/start.ts` mounts Clerk's middleware:
  ```ts
  import { clerkMiddleware } from "@clerk/tanstack-react-start/server";
  import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";

  export default createStartHandler({
    createRouter,
  })(clerkMiddleware(defaultStreamHandler));
  ```
- **Session Resolution:** Clerk middleware intercepts incoming HTTP requests, decodes session tokens/cookies, and hydrates the Clerk auth context on the server side prior to rendering or executing server functions.

---

## Block 2: Root Provider Configuration (`src/routes/__root.tsx`)

The root route layout encapsulates the entire client tree in Clerk's React context.

### Implementation
```tsx
import { ClerkProvider } from "@clerk/tanstack-react-start";

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      signInUrl="/login"
      signUpUrl="/signup"
      signInFallbackRedirectUrl="/opportunities"
      signUpFallbackRedirectUrl="/opportunities"
      appearance={{
        elements: {
          footer: "hidden",
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <AppLayout />
      </QueryClientProvider>
    </ClerkProvider>
  );
}
```

### Explanation
- **Automatic Session Sync:** In TanStack Start, `@clerk/tanstack-react-start` coordinates SSR state with client hydration, avoiding token transmission boilerplate.
- **Client Fallback:** Defines global fallback redirection targets for sign-in and sign-up flows.

---

## Block 3: Server Function Authentication (`src/lib/auth.server.ts`)

All authenticated mutations and database queries are executed via TanStack `createServerFn` RPC endpoints.

### Implementation
```ts
import { auth, clerkClient } from "@clerk/tanstack-react-start/server";

export async function getAuthenticatedUser(): Promise<User> {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("Unauthorized: Missing Clerk authentication session context.");
  }

  let dbUser = await UserService.getUserByClerkId(userId);
  // Reconcile and return user...
  return dbUser;
}
```

### Explanation
- **No Manual Client Token Passing:** Client components do NOT need to manually call `getToken()` or append `Bearer` headers to server functions. `createServerFn` transmits the session cookies automatically.
- **`auth()` Helper:** Accesses verified session data directly on the server without extra round-trips.

---

## Block 4: Lazy User Provisioning & Email Reconciliation

User accounts in the PostgreSQL database are provisioned and synchronized on-demand.

### Implementation
Inside `resolveOrCreateUserDuringOnboarding` and `checkOnboardingStatus`:
1. Check if a database user exists by `clerk_user_id`.
2. If not found, fetch the primary email from Clerk (`clerkClient().users.getUser(userId)`).
3. Check if a user record exists with that email (e.g. from prior invitations or seeds).
4. If found, update `clerk_user_id` on the existing record.
5. If not found, create a new row in `users` via Prisma.
6. Dispatch the welcome email via Resend if not previously sent (`clerkUser.privateMetadata.welcome_email_sent`).

---

## Block 5: Route Protection & Clearance Guards

TanStack Router uses `beforeLoad` guards on routes to enforce authentication and vetting clearance:

### Implementation
```tsx
export const Route = createFileRoute("/onboarding")({
  beforeLoad: async () => {
    const status = await checkOnboardingStatus();
    if (!status?.isAuthenticated) {
      throw redirect({ to: "/login", replace: true });
    }
    if (!status.hasChosenRole) {
      throw redirect({ to: "/get-started", replace: true });
    }
  },
  // ...
});
```

### Explanation
- **Server-Side Evaluation:** Runs before rendering the route component, preventing unauthorized content flashing.
- **Role Enforced Routing:** Directs unconfigured users to `/get-started`, unvetted businesses to `/onboarding`, and completed profiles to `/opportunities` or `/insights`.

---

## Block 6: Customized Executive Theme Integration (`src/routes/signup.tsx` & `src/routes/login.tsx`)

The Clerk components (`<SignUp />` and `<SignIn />`) use custom appearance overrides matching The Relay's Swiss-inspired Executive Monochrome design system:

```tsx
const clerkAppearance = {
  layout: {
    shadow: "none",
    socialButtonsVariant: "blockButton",
    socialButtonsPlacement: "top",
  },
  variables: {
    colorPrimary: "#0F172A",
    colorBackground: "white",
    colorText: "#0F172A",
    colorTextSecondary: "#64748B",
    colorInputText: "#0F172A",
    colorInputBackground: "#F8FAFC",
    borderRadius: "0.75rem",
  },
  elements: {
    card: "w-full max-w-[440px] shadow-xl shadow-slate-900/5 border border-slate-200/80 bg-white p-5 sm:p-8 rounded-2xl",
    formButtonPrimary: "w-full h-12 bg-[#0F172A] hover:bg-slate-800 text-white rounded-xl text-sm font-medium",
    // ...
  },
};
```
