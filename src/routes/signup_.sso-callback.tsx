import { createFileRoute } from "@tanstack/react-router";
import { AuthenticateWithRedirectCallback } from "@clerk/tanstack-react-start";
import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";

export const Route = createFileRoute("/signup_/sso-callback")({
  validateSearch: (search: Record<string, unknown>) => search,
  head: () => ({
    meta: [
      { title: "Authenticating — The Relay" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SignUpSSOCallbackPage,
});

function SignUpSSOCallbackPage() {
  const target = useMemo(() => {
    return "/auth/callback";
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-800 font-sans selection:bg-slate-900 selection:text-white">
      <div className="flex flex-col items-center space-y-4 max-w-sm text-center">
        <img
          src={logoUrl}
          alt="The Relay"
          className="h-10 w-auto object-contain mix-blend-multiply opacity-90"
        />
        <div className="flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
          <span className="font-mono text-xs uppercase tracking-widest text-slate-700 font-semibold">
            Completing Google Authentication...
          </span>
        </div>
        <p className="font-mono text-[10px] text-slate-400 uppercase tracking-widest">
          Establishing confidential operator session...
        </p>
      </div>
      <AuthenticateWithRedirectCallback
        signInForceRedirectUrl={target}
        signUpForceRedirectUrl={target}
        signInFallbackRedirectUrl={target}
        signUpFallbackRedirectUrl={target}
      />
    </div>
  );
}
