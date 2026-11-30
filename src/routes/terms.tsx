import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import logoUrl from "../../assets/icons/white-transparent-horizontal.png";
import { createSeoMeta } from "../lib/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    createSeoMeta({
      title: "Terms of Service — The Relay",
      description:
        "Terms of Service, Clearance Standards & Bilateral Exchange Covenant for The Relay B2B Network.",
      path: "/terms",
    }),
  component: TermsPage,
});

function TermsPage() {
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
              Protocol Document • v1.0
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-slate-950">
            Terms of Service &amp; Fair Exchange Covenant
          </h1>
          <p className="text-sm text-slate-500 font-mono">Effective Date: October 2026</p>

          <div className="prose prose-slate max-w-none text-sm leading-relaxed space-y-6 pt-4 border-t border-slate-200">
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                1. Acceptance of Institutional Terms
              </h2>
              <p className="text-slate-600">
                By accessing or registering with The Relay, you represent and warrant that you
                possess the requisite corporate authority to bind your business organization to
                these Terms and the bilateral exchange protocols governing verified commercial
                listings, warm referrals, and partner dealrooms.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                2. Verification &amp; Clearance Standards
              </h2>
              <p className="text-slate-600">
                All business participants are subject to corporate identity vetting. Listing
                opportunities, introducing qualified referrals, and unlocking mutual contact details
                requires compliance with bilateral verification checks. Misrepresentation of
                business identity, company size, or services will result in immediate clearance
                suspension.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                3. Bilateral Confidentiality &amp; Blinded Dealrooms
              </h2>
              <p className="text-slate-600">
                Opportunities published on The Relay remain blinded until mutual interest is
                formally accepted by both participating organizations. Users agree not to scrape,
                index, or distribute counterparties' commercial data outside authorized bilateral
                transaction channels.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 font-display">
                4. Reciprocal Revenue Covenants
              </h2>
              <p className="text-slate-600">
                Transactions initiated through warm introductions or referral partnerships must
                adhere to agreed fee schedules and covenants ratified within the dealroom agreement
                workflow.
              </p>
            </section>
          </div>

          <div className="pt-8 mt-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-slate-500">
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="hover:text-slate-950 underline underline-offset-4">
                Privacy Policy
              </Link>
              <Link
                to="/trust-and-safety"
                className="hover:text-slate-950 underline underline-offset-4"
              >
                Trust &amp; Safety
              </Link>
            </div>
            <span>The Relay Protocol Terms</span>
          </div>
        </div>
      </div>
    </div>
  );
}
