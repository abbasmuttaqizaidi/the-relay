import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  useMatchRoute,
  useNavigate,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { ClerkProvider, useAuth } from "@clerk/tanstack-react-start";
import { GA_MEASUREMENT_ID, GA_SCRIPT_ID, initAnalytics, trackPageView } from "@/lib/analytics";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { Navbar } from "@/components/navbar";
import { GlobalTurnDock } from "@/components/GlobalTurnDock";
import { ExecutiveToastContainer, GlobalExchangeActivityModal } from "@/design-system";
import { useQuery } from "@tanstack/react-query";
import { fetchOnboardingStatusForQuery, clearRecentOnboardingStatus } from "@/lib/onboarding-query";
import { getCommunityProfile } from "@/functions/communityProfile";
import { GlobalAssociationBanner } from "@/components/association/GlobalAssociationBanner";
import { CommunityMemberBanner } from "@/components/community/CommunityMemberBanner";
import { BusinessAssociationModal } from "@/components/association/BusinessAssociationModal";
import { SwitchProfileModal } from "@/components/profile/SwitchProfileModal";
import { RelayGoogleOneTap } from "@/components/RelayGoogleOneTap";
import { useIsSigningOut, isSigningOutActive } from "@/lib/logout";
import { Loader2 } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  if (isSigningOutActive()) {
    if (typeof window !== "undefined") {
      window.location.href = "/";
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-200 border-t-slate-900 mx-auto" />
          <p className="text-xs font-mono text-slate-500 uppercase tracking-wider">Signing out...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "The Relay B2B — Opportunity Platform & Referral Exchange" },
      {
        name: "description",
        content:
          "The Relay is an operator-grade B2B opportunity platform and referral exchange for verified businesses to exchange commercial partnerships, warm referrals, and verified vendors.",
      },
      {
        name: "keywords",
        content:
          "The Relay B2B, Relay B2B, Relay B2B platform, Relay B2B website, Relay opportunity platform, Relay referral exchange, B2B opportunity network, commercial partnership exchange",
      },
      { property: "og:site_name", content: "The Relay" },
      { property: "og:title", content: "The Relay B2B — Opportunity Platform & Referral Exchange" },
      {
        property: "og:description",
        content:
          "An operator-grade B2B opportunity network and referral exchange where verified businesses exchange partnerships and growth opportunities.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "The Relay B2B — Opportunity Platform & Referral Exchange" },
      {
        name: "twitter:description",
        content:
          "Operator-grade B2B opportunity platform and referral exchange for verified businesses.",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&family=Dancing+Script:wght@600;700&family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap",
      },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var s = window.location.search || '';
                  var h = window.location.hash || '';
                  if (
                    s.indexOf('__clerk') !== -1 ||
                    h.indexOf('__clerk') !== -1 ||
                    s.indexOf('status=') !== -1 ||
                    h.indexOf('status=') !== -1 ||
                    s.indexOf('created_session_id') !== -1 ||
                    h.indexOf('created_session_id') !== -1 ||
                    s.indexOf('redirect_url') !== -1 ||
                    h.indexOf('redirect_url') !== -1
                  ) {
                    document.documentElement.classList.add('clerk-oauth-resolving');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        <HeadContent />
        {import.meta.env.PROD && (
          <>
            <script
              id={GA_SCRIPT_ID}
              async
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
            />
            <script
              id={`${GA_SCRIPT_ID}-init`}
              dangerouslySetInnerHTML={{
                __html: `
                  window.dataLayer = window.dataLayer || [];
                  function gtag(){window.dataLayer.push(arguments);}
                  window.gtag = window.gtag || gtag;
                  window.gtag('js', new Date());
                  window.gtag('config', '${GA_MEASUREMENT_ID}', { send_page_view: false });
                  window.__relayGaInitialized = true;
                `,
              }}
            />
          </>
        )}
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function AppLayout() {
  const isSigningOut = useIsSigningOut();
  const { isSignedIn, isLoaded, userId } = useAuth();
  const navigate = useNavigate();
  const location = useRouterState({
    select: (state) => state.location,
  });

  const isFullBleedAuthRoute =
    location.pathname === "/get-started" ||
    location.pathname.startsWith("/signup") ||
    location.pathname.startsWith("/login") ||
    location.pathname.startsWith("/sign-up") ||
    location.pathname.startsWith("/sign-in") ||
    location.pathname.startsWith("/sso-callback") ||
    location.pathname.startsWith("/auth");

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      clearRecentOnboardingStatus();
    }
  }, [isLoaded, isSignedIn]);

  const { data: onboardingData, isLoading: onboardingLoading } = useQuery({
    queryKey: ["onboarding-status", userId],
    queryFn: async () => await fetchOnboardingStatusForQuery(isSignedIn),
    enabled: Boolean(isLoaded && isSignedIn),
    staleTime: 1000 * 60 * 1,
  });

  const business = onboardingData?.business || null;
  const hasBusiness = Boolean(business);

  const preloadedCommunityProfile = onboardingData?.communityProfile;
  const { data: fetchedCommunityProfile, isLoading: loadingCommunity } = useQuery({
    queryKey: ["community-profile", userId],
    queryFn: async () => {
      if (!isSignedIn) return null;
      return await getCommunityProfile();
    },
    enabled: Boolean(
      isLoaded &&
        isSignedIn &&
        onboardingData?.isAuthenticated &&
        onboardingData?.hasChosenRole &&
        !hasBusiness &&
        onboardingData?.profile_type !== "business" &&
        !isFullBleedAuthRoute &&
        preloadedCommunityProfile === undefined,
    ),
    staleTime: 1000 * 60 * 2,
  });
  const communityProfile = preloadedCommunityProfile !== undefined ? preloadedCommunityProfile : fetchedCommunityProfile;
  const resolvedIsCommunityMember =
    !hasBusiness &&
    (onboardingData?.profile_type === "community_member" ||
      onboardingData?.profile_type === "associate" ||
      communityProfile?.profile_type === "community_member" ||
      communityProfile?.profile_type === "associate");

  const isAuthResolving = !isLoaded || (isSignedIn && (onboardingLoading || loadingCommunity));
  const cachedAccountMode = typeof window !== "undefined" ? localStorage.getItem("relay_account_mode") : null;

  const isCommunityMember = hasBusiness
    ? false
    : isAuthResolving && cachedAccountMode
      ? cachedAccountMode === "community_member"
      : resolvedIsCommunityMember;

  const isVerifiedBusinessOperator = Boolean(
    hasBusiness && onboardingData?.onboardingCompleted
  );

  const isBusinessProfileAccount = Boolean(
    isVerifiedBusinessOperator ||
      onboardingData?.profile_type === "business" ||
      (isAuthResolving && cachedAccountMode === "business"),
  );

  const showSidebar = Boolean(
    isSignedIn &&
      !isAuthResolving &&
      isBusinessProfileAccount &&
      !isCommunityMember &&
      !isFullBleedAuthRoute
  );

  useEffect(() => {
    if (isLoaded && typeof document !== "undefined") {
      document.documentElement.classList.remove("clerk-oauth-resolving");
    }
  }, [isLoaded]);

  // OAuth recovery safety net:
  // Only restore a pending return URL once the user is an active Phase-2 platform user (profile_type chosen).
  useEffect(() => {
    if (isLoaded && isSignedIn && !onboardingLoading && onboardingData?.isAuthenticated && typeof window !== "undefined") {
      if (!onboardingData.hasChosenRole || !onboardingData.profile_type) {
        try {
          sessionStorage.removeItem("relay_auth_return_url");
        } catch (_) {}
        return;
      }
      if (location.pathname === "/") {
        const returnUrl = sessionStorage.getItem("relay_auth_return_url");
        if (returnUrl && returnUrl !== "/" && returnUrl !== "/home") {
          sessionStorage.removeItem("relay_auth_return_url");
          const [path, hash] = returnUrl.split("#");
          navigate({ to: path as any, hash: hash ? `#${hash}` : undefined });
        }
      }
    }
  }, [isLoaded, isSignedIn, onboardingLoading, onboardingData, location.pathname, navigate]);

  // Strict Role Selection Lock:
  // If user is authenticated but profile_type is null, control strictly stays on /get-started!
  const isUnchosenRole = Boolean(
    isSignedIn &&
      !onboardingLoading &&
      onboardingData?.isAuthenticated &&
      (!onboardingData.hasChosenRole || !onboardingData.profile_type)
  );

  useEffect(() => {
    if (isUnchosenRole) {
      const isAllowedRoute =
        location.pathname === "/get-started" ||
        location.pathname.startsWith("/admin") ||
        location.pathname.startsWith("/auth") ||
        location.pathname.startsWith("/login") ||
        location.pathname.startsWith("/signup");

      if (!isAllowedRoute) {
        navigate({ to: "/get-started", replace: true });
      }
    }
  }, [isUnchosenRole, location.pathname, navigate]);

  if (isSigningOut) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-200 border-t-slate-900 mx-auto" />
          <p className="text-xs font-mono text-slate-500 uppercase tracking-wider">Signing out...</p>
        </div>
      </div>
    );
  }

  // Intercepting flash screen: If profile_type is null and user is outside /get-started, display clean loading while redirecting
  if (
    isUnchosenRole &&
    location.pathname !== "/get-started" &&
    !location.pathname.startsWith("/admin") &&
    !location.pathname.startsWith("/auth") &&
    !location.pathname.startsWith("/login") &&
    !location.pathname.startsWith("/signup")
  ) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-800 font-sans selection:bg-slate-900 selection:text-white">
        <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
          <img
            src={logoUrl}
            alt="The Relay"
            className="h-10 w-auto object-contain mix-blend-multiply opacity-90"
          />
          <div className="flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
            <span className="font-mono text-xs uppercase tracking-widest text-slate-700 font-semibold">
              Redirecting to workspace setup...
            </span>
          </div>
          <p className="font-mono text-[10px] text-slate-400 uppercase tracking-widest">
            Establishing confidential operator session...
          </p>
        </div>
      </div>
    );
  }

  // Full-screen focused onboarding route or auth callback (no navbar, no switch button, no docks)
  if (location.pathname === "/get-started" || location.pathname.startsWith("/auth")) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col selection:bg-slate-900 selection:text-white">
        <main className="flex-1 flex flex-col w-full">
          <Outlet />
        </main>
        <ExecutiveToastContainer />
        <Toaster position="bottom-right" visibleToasts={1} />
      </div>
    );
  }

  const isRootAuthRedirecting =
    location.pathname === "/" && Boolean(isSignedIn) && !isSigningOut;

  return (
    <div className="min-h-screen bg-[#F7F9FB] flex flex-col">
      {!isRootAuthRedirecting && <Navbar />}
      <main
        className={
          isRootAuthRedirecting
            ? "flex-1 flex flex-col w-full"
            : showSidebar
              ? "pt-16 md:pl-60 flex-1 flex flex-col w-full"
              : isSignedIn
                ? "pt-16 flex-1 flex flex-col w-full"
                : "flex-1 flex flex-col w-full"
        }
      >
        {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <CommunityMemberBanner />}
        {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <GlobalAssociationBanner />}
        <Outlet />
      </main>
      {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <BusinessAssociationModal />}
      {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <SwitchProfileModal />}
      {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <GlobalTurnDock />}
      {isSignedIn && !isFullBleedAuthRoute && !isRootAuthRedirecting && <GlobalExchangeActivityModal />}
      {!isSignedIn && <RelayGoogleOneTap />}
      <ExecutiveToastContainer />
      <Toaster position="bottom-right" visibleToasts={1} />
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const publishableKey =
    import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ||
    (typeof process !== "undefined" ? (process.env?.CLERK_PUBLISHABLE_KEY as string) : undefined);

  const location = useRouterState({
    select: (state) => state.location,
  });

  useEffect(() => {
    initAnalytics();
  }, []);

  useEffect(() => {
    trackPageView(location.pathname, location.searchStr);
  }, [location.pathname, location.searchStr]);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      import.meta.env.PROD &&
      window.location.hostname !== 'localhost' &&
      !window.location.hostname.match(/^(127\.|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/)
    ) {
      (function() {
        const win = window as any;
        win.__insp = win.__insp || [];
        win.__insp.push(['wid', 2139138225]);
        var ldinsp = function(){
          if(typeof win.__inspld != "undefined") return;
          win.__inspld = 1;
          var insp = document.createElement('script');
          insp.type = 'text/javascript';
          insp.async = true;
          insp.id = "inspsync";
          insp.src = ('https:' == document.location.protocol ? 'https' : 'http') + '://cdn.inspectlet.com/inspectlet.js?wid=2139138225&r=' + Math.floor(new Date().getTime()/3600000);
          var x = document.getElementsByTagName('script')[0];
          if (x && x.parentNode) {
            x.parentNode.insertBefore(insp, x);
          }
        };
        setTimeout(ldinsp, 0);
      })();
    }
  }, []);

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      signInUrl="/login"
      signUpUrl="/signup"
      signInFallbackRedirectUrl="/auth/callback"
      signUpFallbackRedirectUrl="/auth/callback"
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
