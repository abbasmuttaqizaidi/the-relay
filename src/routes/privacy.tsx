import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — The Relay" },
      {
        name: "description",
        content: "Data Protection, Bilateral Confidentiality & Privacy Policy for The Relay.",
      },
    ],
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
          </div>
        </div>
      </div>
    </div>
  );
}
