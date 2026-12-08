import type { Metadata } from "next";
import { Compare, Plans } from "../_landing/plans";
import { PricingFaq } from "../_landing/faq";
import { mono, serif } from "../_landing/fonts";
import { Footer, Last, Nav, planPics } from "../_landing/parts";
import { SmoothScroll } from "../_landing/smooth";
import "../_landing/landing.css";

// Every price, limit and feature on this page comes from src/lib/plans.ts, the
// same file the server enforces, so the page can never promise something else.

export const metadata: Metadata = {
  title: "Pricing: Dumpling",
  description: "Unlimited testers on every paid plan. Start free, and pay only for the managers who run testing.",
};

export default function PricingPage() {
  return (
    <div className={`lp ${serif.variable} ${mono.variable}`}>
      <Nav here="pricing" />
      <main className="lp-main lp-pricing-page">
        <section className="lp-pricing" aria-labelledby="pricing-h">
          <div className="lp-wrap">
            <p className="lp-label">Pricing</p>
            <h1 id="pricing-h">Unlimited testers on every paid plan.</h1>
            <p className="lp-lede">Start free. Upgrade when you need more products, AI-read notes or integrations. You only pay for the managers who run testing; testers and developers are always included.</p>
            <Plans pics={planPics()}>
              <Compare />
            </Plans>
            <PricingFaq />
          </div>
        </section>
        <Last />
      </main>
      <Footer here="pricing" />
      <SmoothScroll />
    </div>
  );
}
