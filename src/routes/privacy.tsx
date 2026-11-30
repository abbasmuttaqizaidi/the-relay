import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";
import { createSeoMeta } from "../lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () =>
    createSeoMeta({
      title: "Privacy Policy — The Relay",
      description:
        "Data Protection, OAuth Identity Handling, Bilateral Confidentiality & Privacy Policy for The Relay.",
      path: "/privacy",
    }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans selection:bg-slate-900 selection:text-white">
      <div className="max-w-4xl mx-auto px-6 py-12">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-500 hover:text-slate-900 mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>

        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <img src={logoUrl} alt="The Relay" className="h-8 w-auto mix-blend-multiply" />
            <span className="font-mono text-xs uppercase tracking-widest text-slate-400">
              Privacy Framework • v1.0
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-slate-950">
            Privacy Policy &amp; Confidentiality Guarantee
          </h1>
          <p className="text-sm text-slate-500 font-mono">Effective Date: October 2026</p>

          <div className="prose prose-slate max-w-none text-sm leading-relaxed space-y-6 pt-4 border-t border-slate-200">
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                1. Zero Public Data Indexing
              </h2>
              <p className="text-slate-600">
                The Relay is built with privacy by default. Unreleased commercial pitches, pipeline
                data, and executive contact details are strictly shielded from search engine
                crawlers and public indexers.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                2. Information Collection &amp; Use
              </h2>
              <p className="text-slate-600">
                We collect company profile information, executive contact information, and listings
                data strictly to facilitate verified bilateral handshakes between authorized
                commercial partners. We do not sell corporate lists or telemetry to third-party ad
                networks.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                3. Bilateral Reveal Mechanics
              </h2>
              <p className="text-slate-600">
                Contact information (direct email, executive phone, LinkedIn handles) remains masked
                until both parties mutually ratify interest in an opportunity, unlocking bilateral
                transparency.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                4. Authentication &amp; Google Identity Providers
              </h2>
              <p className="text-slate-600">
                Authentication is managed via Clerk, including email verification and Google OAuth /
                Google One Tap sign-in. When you sign in with Google, we only receive your verified
                identity credentials (name, primary email address, and profile avatar) strictly to
                create your session and verify corporate identity. We do not request access to your
                Gmail messages, contacts, calendar, or Google Drive files.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                5. Data Retention &amp; Account Deletion
              </h2>
              <p className="text-slate-600">
                We retain account, company profile, and bilateral exchange records only while your
                account remains active or as required to enforce ratified exchange covenants and
                legal compliance obligations. You can update profile details in account settings or
                request account removal at any time through our governance and support channels.
              </p>
            </section>
          </div>

          <div className="pt-8 mt-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-slate-500">
            <div className="flex items-center gap-4">
              <Link to="/terms" className="hover:text-slate-950 underline underline-offset-4">
                Terms of Service
              </Link>
              <Link
                to="/trust-and-safety"
                className="hover:text-slate-950 underline underline-offset-4"
              >
                Trust &amp; Safety
              </Link>
            </div>
            <span>The Relay Privacy Framework</span>
          </div>
        </div>
      </div>
    </div>
  );
}
