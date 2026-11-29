import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@clerk/tanstack-react-start";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";
import { checkOnboardingStatus } from "../functions/checkOnboardingStatus";
import { resolveAuthTarget } from "../lib/auth-resolver";

export const Route = createFileRoute("/auth/callback")({
  head: () => ({
    meta: [
      { title: "Authenticating — The Relay" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  const [statusMessage, setStatusMessage] = useState("Verifying workspace credentials...");

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      navigate({ to: "/login", replace: true });
      return;
    }

    let isCancelled = false;

    async function resolve() {
      try {
        setStatusMessage("Establishing confidential session...");
        const status = await checkOnboardingStatus();
        if (isCancelled) return;

        let returnUrl: string | null = null;
        let pendingContributor = false;

        try {
          returnUrl = sessionStorage.getItem("relay_auth_return_url");
          if (returnUrl) {
            sessionStorage.removeItem("relay_auth_return_url");
          }
          pendingContributor = Boolean(
            sessionStorage.getItem("relay_pending_contributor_onboarding")
          );
          if (pendingContributor) {
            sessionStorage.removeItem("relay_pending_contributor_onboarding");
          }
        } catch (_) {}

        const target = resolveAuthTarget({
          status,
          returnUrl,
          pendingContributor,
        });

        const [path, hash] = target.split("#");
        navigate({
          to: path as any,
          hash: hash ? `#${hash}` : undefined,
          replace: true,
        });
      } catch (err) {
        console.error("[AuthCallback] Error resolving destination:", err);
        navigate({ to: "/insights", replace: true });
      }
    }

    resolve();

    return () => {
      isCancelled = true;
    };
  }, [isLoaded, isSignedIn, navigate]);

  return (
    <div className="min-h-screen w-full bg-[#010611] flex flex-col items-center justify-center p-6 text-white font-sans selection:bg-white/20">
      <div className="flex flex-col items-center space-y-6 max-w-sm text-center">
        <img
          src={logoUrl}
          alt="The Relay"
          className="h-10 w-auto object-contain brightness-0 invert"
        />
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
          <span className="font-mono text-xs uppercase tracking-widest text-slate-300 font-semibold">
            {statusMessage}
          </span>
        </div>
        <p className="font-mono text-[10px] text-slate-500 uppercase tracking-widest">
          Secure operator authentication in progress
        </p>
      </div>
    </div>
  );
}
