"use client";
import Link from "next/link";
import { Band, Kicker, SitePage } from "../SiteChrome";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";
import { TRIAL_DAYS } from "@/lib/plans";

export default function TermsPage() {
  return (
    <SitePage>
      <Band className="legal-band" label="Terms">
        <div className="legal-side"><Kicker n="§">Terms</Kicker></div>
        <article className="legal">
        <h1>Terms</h1>
        <p className="legal-date">Last updated 8 December 2026</p>
        <p className="legal-lead">These are the terms for using Dumpling. They’re short on purpose. By making an account, you agree to them. Questions go to <a href={contactHref()}>{CONTACT_EMAIL}</a>.</p>

        <h2>Accounts</h2>
        <p>An account is for one person. Keep your password to yourself; you’re responsible for what’s done with your account. A team’s admins choose its plan, and its managers choose who joins its products.</p>

        <h2>Your content</h2>
        <p>What your team and your testers put into Dumpling stays yours. You let us store it and process it only to run Dumpling for you, as the <Link href="/privacy">privacy page</Link> describes. If you invite testers or collect feedback from your app’s users, it’s up to you to have the right to collect what they send.</p>

        <h2>Plans and payment</h2>
        <ul>
          <li>The free plan costs nothing. Paid plans are billed in advance, monthly or yearly, through Stripe.</li>
          <li>Prices are in pounds (GBP) and exclude VAT, which is added where it applies.</li>
          <li>Team and Business include a {TRIAL_DAYS}-day trial the first time a team upgrades.</li>
          <li>Changing plan is prorated. Cancelling takes effect at the end of the period you’ve paid for, after which the team moves to the free plan and keeps its data.</li>
          <li>Each plan has limits on testers, products and AI-read notes, listed on the <Link href="/pricing">pricing page</Link>. When a month’s AI-read notes run out, Dumpling keeps working with plain rules until the next month.</li>
          <li>If a payment fails, Stripe tries again. If the subscription ends unpaid, the team moves to the free plan.</li>
        </ul>

        <h2>Using it fairly</h2>
        <p>Don’t use Dumpling to break the law, to send anything harmful, to get into accounts or data that aren’t yours, or to overload or attack the service. We may suspend an account that does.</p>

        <h2>The service</h2>
        <p>We work to keep Dumpling running and your data safe, but it’s provided as it is, without a promise that it will never be down or never make a mistake. Its AI suggests; a person on your team decides. Check what matters before you act on it.</p>

        <h2>Ending</h2>
        <p>You can stop at any time and delete your account from Settings, then Account. If these terms change in a way that matters, we’ll update the date above.</p>
        </article>
      </Band>
    </SitePage>
  );
}
