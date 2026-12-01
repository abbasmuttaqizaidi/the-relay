import { createFileRoute, useNavigate, redirect, isRedirect } from "@tanstack/react-router";
import { useAuth, useClerk } from "@clerk/tanstack-react-start";
import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, User, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { setUserProfileType } from "../functions/communityProfile";
import { safeSignOut } from "@/lib/logout";
import {
  fetchOnboardingStatusForQuery,
  primeOnboardingStatus,
  resolveOnboardingStatusForRoute,
} from "../lib/onboarding-query";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";

export const Route = createFileRoute("/get-started")({
  beforeLoad: async ({ context }) => {
    try {
      const status = await resolveOnboardingStatusForRoute(context?.queryClient);
      if (!status?.isAuthenticated) {
        throw redirect({ to: "/login", replace: true });
      }

      // If user has not chosen a role yet (profile_type is null), strictly stay on /get-started
      if (!status.hasChosenRole || !status.profile_type) {
        return { status };
      }

      // If user has already chosen a role, route to their active surface
      if (status.profile_type === "business") {
        if (!status.hasBusiness) {
          throw redirect({ to: "/onboarding", replace: true });
        }
        throw redirect({ to: "/opportunities", replace: true });
      }

      if (status.profile_type === "community_member" || status.profile_type === "associate") {
        throw redirect({ to: "/insights", replace: true });
      }

      return { status };
    } catch (err) {
      if (isRedirect(err)) {
        throw err;
      }
      return { status: null };
    }
  },
  head: () => ({
    meta: [
      { title: "Get Started — The Relay" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: GetStartedPage,
});

function GetStartedPage() {
  const { isSignedIn, isLoaded, userId } = useAuth();
  const clerk = useClerk();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedRole, setSelectedRole] = useState<"business" | "community_member" | null>(null);
  const [loading, setLoading] = useState(false);
  const isSelectingRef = useRef(false);

  // Share the React Query onboarding-status cache with AppLayout instead of firing duplicate calls
  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status", userId],
    queryFn: async () => await fetchOnboardingStatusForQuery(isSignedIn),
    enabled: Boolean(isLoaded && isSignedIn),
    staleTime: 1000 * 60 * 1,
  });

  // Redirect guard when user is signed out or already has a persisted role
  useEffect(() => {
    if (!isLoaded || isSelectingRef.current) return;

    if (!isSignedIn) {
      navigate({ to: "/login", replace: true });
      return;
    }

    if (!onboardingStatus?.isAuthenticated || !onboardingStatus.hasChosenRole || !onboardingStatus.profile_type) {
      return;
    }

    if (onboardingStatus.profile_type === "business") {
      if (!onboardingStatus.hasBusiness) {
        navigate({ to: "/onboarding", replace: true });
      } else {
        navigate({ to: "/opportunities", replace: true });
      }
    } else if (
      onboardingStatus.profile_type === "community_member" ||
      onboardingStatus.profile_type === "associate"
    ) {
      navigate({ to: "/insights", replace: true });
    }
  }, [isLoaded, isSignedIn, onboardingStatus, navigate]);

  const handleSelectRole = async (role: "business" | "community_member") => {
    if (loading || isSelectingRef.current) return;
    isSelectingRef.current = true;
    setSelectedRole(role);
    setLoading(true);

    try {
      const updatedUser = await setUserProfileType({ data: { profile_type: role } });

      // Cancel any in-flight onboarding-status fetch so a stale pre-selection response
      // cannot overwrite the updated role cache and bounce the user back to /get-started.
      await queryClient.cancelQueries({ queryKey: ["onboarding-status"] });

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("relay_account_mode", role);
        } catch {}
      }

      const nextStatus = (prev: any) => ({
        ...(prev || {}),
        isAuthenticated: true,
        isPlatformUser: true,
        dbUserExists: true,
        hasChosenRole: true,
        profile_type: role,
        onboardingCompleted: false,
      });

      primeOnboardingStatus(queryClient, nextStatus(queryClient.getQueryData(["onboarding-status", userId])), userId);
      if (userId) {
        queryClient.setQueryData(["onboarding-status", userId], nextStatus);
        if (updatedUser) {
          queryClient.setQueryData(["community-profile", userId], updatedUser);
        }
      }
      queryClient.setQueryData(["onboarding-status"], nextStatus);

      if (role === "business") {
        navigate({ to: "/onboarding", replace: true });
      } else {
        navigate({ to: "/insights", replace: true });
      }
    } catch (err: any) {
      console.error("[GetStarted] Role selection error:", err);
      toast.error(err?.message || "Failed to initialize role. Please try again.");
      isSelectingRef.current = false;
      setLoading(false);
      setSelectedRole(null);
    }
  };

  if (!isLoaded || !isSignedIn) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 font-sans">
        <div className="flex flex-col items-center space-y-4">
          <img
            src={logoUrl}
            alt="The Relay"
            className="h-10 w-auto object-contain mix-blend-multiply opacity-90"
          />
          <div className="flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
            <span className="font-mono text-xs uppercase tracking-widest text-slate-700 font-semibold">
              Preparing account workspace...
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] flex flex-col items-center justify-center p-4 sm:p-6 lg:p-8 font-sans selection:bg-slate-900 selection:text-white">
      <main className="w-full max-w-3xl mx-auto flex flex-col items-center text-center py-8">
        {/* Subtle Brand Logo */}
        <div className="mb-6 sm:mb-8">
          <img
            src={logoUrl}
            alt="The Relay"
            className="h-8 sm:h-9 w-auto object-contain mix-blend-multiply opacity-90"
          />
        </div>

        {/* Minimal Instruction (No big headings) */}
        <div className="space-y-2 mb-8 sm:mb-10 max-w-md">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.2em] font-semibold text-slate-500 bg-slate-200/60 px-3 py-1 rounded-full">
            Account Setup
          </span>
          <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight text-slate-950 pt-1">
            How would you like to participate?
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
            Choose your primary account type. You can switch or connect profiles later.
          </p>
        </div>

        {/* 2-Option Card Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 w-full max-w-2xl">
          {/* Card 1: Verified Business */}
          <button
            type="button"
            onClick={() => handleSelectRole("business")}
            disabled={loading}
            className={`group relative flex flex-col justify-between text-left p-6 sm:p-7 rounded-2xl bg-white border transition-all duration-200 cursor-pointer ${
              selectedRole === "business"
                ? "border-slate-950 ring-2 ring-slate-950 shadow-lg"
                : "border-slate-200 hover:border-slate-900 hover:shadow-xl hover:shadow-slate-900/5"
            }`}
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 group-hover:bg-slate-950 group-hover:text-white transition-colors duration-200 flex items-center justify-center text-slate-900">
                {loading && selectedRole === "business" ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Building2 className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  Company / Agency / Founder
                </div>
                <div className="text-base sm:text-lg font-display font-bold text-slate-950">
                  Verified Business
                </div>
                <p className="text-xs text-slate-500 leading-relaxed pt-1">
                  Exchange commercial partnerships, monetize unserviceable leads, and connect in private bilateral dealrooms.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-900 group-hover:text-orange-600 transition-colors">
              <span>{loading && selectedRole === "business" ? "Preparing..." : "Continue as Business"}</span>
              <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* Card 2: Community Member */}
          <button
            type="button"
            onClick={() => handleSelectRole("community_member")}
            disabled={loading}
            className={`group relative flex flex-col justify-between text-left p-6 sm:p-7 rounded-2xl bg-white border transition-all duration-200 cursor-pointer ${
              selectedRole === "community_member"
                ? "border-slate-950 ring-2 ring-slate-950 shadow-lg"
                : "border-slate-200 hover:border-slate-900 hover:shadow-xl hover:shadow-slate-900/5"
            }`}
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 group-hover:bg-slate-950 group-hover:text-white transition-colors duration-200 flex items-center justify-center text-slate-900">
                {loading && selectedRole === "community_member" ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <User className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  Individual Contributor
                </div>
                <div className="text-base sm:text-lg font-display font-bold text-slate-950">
                  Community Member
                </div>
                <p className="text-xs text-slate-500 leading-relaxed pt-1">
                  Participate in operator advisory, share tactical knowledge playbooks, and build peer reputation.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-slate-900 group-hover:text-orange-600 transition-colors">
              <span>{loading && selectedRole === "community_member" ? "Preparing..." : "Continue as Contributor"}</span>
              <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
            </div>
          </button>
        </div>

        {/* Quiet footer reassurance & optional sign out */}
        <div className="flex flex-wrap items-center justify-center gap-3 mt-8 text-[11px] font-mono text-slate-400 uppercase tracking-widest">
          <span>Enterprise verification &amp; KYC required for commercial exchanges</span>
          <span className="hidden sm:inline text-slate-300">•</span>
          <button
            type="button"
            onClick={() => safeSignOut(clerk.signOut)}
            className="hover:text-slate-800 underline underline-offset-2 transition-colors cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </main>
    </div>
  );
}
