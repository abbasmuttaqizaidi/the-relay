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
  const [syncStalled, setSyncStalled] = useState(false);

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
        let status = await checkOnboardingStatus();
        if (isCancelled) return;

        // If client is signed in via Clerk SDK but server session cookie is still propagating, retry once briefly.
        if (!status?.isAuthenticated) {
          await new Promise((r) => setTimeout(r, 500));
          if (isCancelled) return;
          status = await checkOnboardingStatus();
          if (isCancelled) return;
        }

        // Prevent /auth/callback <-> /login infinite redirect loop if client is signed in while server session fails to attach
        if (!status?.isAuthenticated) {
          setSyncStalled(true);
          return;
        }

        let returnUrl: string | null = null;

        try {
          returnUrl = sessionStorage.getItem("relay_auth_return_url");
          if (returnUrl) {
            sessionStorage.removeItem("relay_auth_return_url");
          }
        } catch (_) {}

        const target = resolveAuthTarget({
          status,
          returnUrl,
        });

        const [path, hash] = target.split("#");
        navigate({
          to: path as any,
          hash: hash ? `#${hash}` : undefined,
          replace: true,
        });
      } catch (err) {
        console.error("[AuthCallback] Error resolving destination:", err);
        navigate({ to: "/get-started", replace: true });
      }
    }

    resolve();

    return () => {
      isCancelled = true;
    };
  }, [isLoaded, isSignedIn, navigate]);

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-800 font-sans selection:bg-slate-900 selection:text-white">
      <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
        <img
          src={logoUrl}
          alt="The Relay"
          className="h-10 w-auto object-contain mix-blend-multiply opacity-90"
        />
        {syncStalled ? (
          <div className="space-y-3 pt-1">
            <p className="text-sm font-medium text-slate-800">
              Your session is taking longer than expected to sync.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-slate-950 text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Retry Session Sync
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
              <span className="font-mono text-xs uppercase tracking-widest text-slate-700 font-semibold">
                {statusMessage}
              </span>
            </div>
            <p className="font-mono text-[10px] text-slate-400 uppercase tracking-widest">
              Establishing confidential operator session...
            </p>
          </>
        )}
      </div>
    </div>
  );
}
