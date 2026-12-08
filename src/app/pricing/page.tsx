"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, Minus } from "lucide-react";
import { Bun } from "../ui";
import { Band, Kicker, SitePage } from "../SiteChrome";
import { PLANS, TRIAL_DAYS, fmtLimit, type Interval, type Plan } from "@/lib/plans";
import { contactHref } from "@/lib/contact";

// Every price, limit and feature on this page comes from src/lib/plans.ts, the
// same file the server enforces, so the page can never promise something else.

const money = (n: number) => `£${Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toFixed(2)}`;
const custom = (p: Plan) => p.monthly === null;
const team = PLANS.find((p) => p.id === "team")!;
// What paying yearly saves, in months, read from the Team plan's two prices.
const FREE_MONTHS = team.monthly ? Math.round(12 - ((team.yearly ?? team.monthly) * 12) / team.monthly) : 0;
const ENTERPRISE_MAIL = contactHref("Dumpling Enterprise");

function Price({ p, interval }: { p: Plan; interval: Interval }) {
  if (custom(p)) {
    return (
      <div className="pr-price">
        <span className="pr-from">From</span><b>{money(p.yearly ?? 0)}</b><span>a month</span>
        <small>Billed yearly, shaped to your organisation</small>
      </div>
    );
  }
  if (!p.monthly) {
    return <div className="pr-price"><b>£0</b><span>for good</span><small>No card needed</small></div>;
  }
  const each = interval === "year" ? p.yearly ?? p.monthly : p.monthly;
  return (
    <div className="pr-price">
      <b>{money(each)}</b><span>a month</span>
      <small>{interval === "year" ? `${money(each * 12)} billed yearly` : "Billed monthly"}, plus VAT where it applies</small>
    </div>
  );
}

function Cta({ p, interval }: { p: Plan; interval: Interval }) {
  if (custom(p)) return <a className="site-btn ghost lg pr-cta" href={ENTERPRISE_MAIL}>Talk to us</a>;
  if (!p.monthly) return <Link className="site-btn ghost lg pr-cta" href="/signup">Start free</Link>;
  return (
    <Link className={`site-btn lg pr-cta${p.id === "team" ? "" : " ghost"}`} href={`/signup?plan=${p.id}&interval=${interval}`}>
      Start {TRIAL_DAYS}-day trial <ArrowRight size={14} />
    </Link>
  );
}

type Row = { label: string; value: (p: Plan) => string | boolean };
const ROWS: Row[] = [
  { label: "Testers", value: (p) => fmtLimit(p.testers) },
  { label: "Products", value: (p) => fmtLimit(p.workspaces) },
  { label: "AI-read notes a month", value: (p) => (p.aiNotes ? `${fmtLimit(p.aiNotes)}${custom(p) ? "+" : ""}` : "None") },
  { label: "Developers", value: () => "Unlimited" },
  { label: "Managers", value: (p) => (p.managers === Infinity ? "Unlimited" : p.extraManager ? `${p.managers} included, then £${p.extraManager.monthly} each` : `${p.managers}`) },
  { label: "Guided test runs", value: () => true },
  { label: "Release sign-off with a printable report", value: () => true },
  { label: "Retests when a fix lands", value: () => true },
  { label: "Duplicate folding", value: (p) => (p.aiNotes ? "AI, rules as backup" : "Plain rules") },
  { label: "Drafted tickets and follow-up questions", value: (p) => p.aiNotes > 0 },
  { label: "Feedback widget with screenshots and logs", value: () => true },
  { label: "Session replay", value: (p) => p.replay },
  { label: "Notes from Intercom, Zendesk, Slack, email and webhooks", value: (p) => p.api },
  { label: "Intake API", value: (p) => p.api },
  { label: "Two-way GitHub, Jira, Linear and Azure DevOps", value: (p) => p.integrations },
  { label: "Slack alerts", value: (p) => p.integrations },
  { label: "Decision log export", value: (p) => p.auditExport },
  { label: "Support", value: (p) => p.support },
];

function Cell({ v }: { v: string | boolean }) {
  if (v === true) return <Check size={16} aria-label="Included" className="pr-yes" />;
  if (v === false) return <Minus size={16} aria-label="Not included" className="pr-no" />;
  return <>{v}</>;
}

const FAQ: { q: string; a: string }[] = [
  {
    q: "Do testers cost extra?",
    a: "No. Team, Business and Enterprise include unlimited testers, so you can invite a client’s whole team without doing sums first. Developers are free on every plan. Only Free has a tester limit: 25, counting each person once however many products they test, plus invitations still waiting.",
  },
  {
    q: "How do manager seats work?",
    a: "Managers review notes, decide what becomes a ticket and sign off releases. Team includes 3 and Business includes 10. Each manager after that is £15 a month (£12.50 a month on yearly billing), added to your bill when you make someone a manager and prorated, so you only pay for the rest of the month. One person is one seat, however many products they manage.",
  },
  {
    q: "What counts as a product?",
    a: "One thing you test, with its own scripts, testers, notes and tickets: a web app, a mobile app, or a client’s project if you’re an agency. Each release cycle of the same product doesn’t count again.",
  },
  {
    q: "What’s an AI-read note?",
    a: "One note from a tester or your app that the model reads, to fold it with others like it and draft what comes next. The free plan reads every note with plain rules, which cost nothing to run. If a month’s AI notes run out, Dumpling keeps working with plain rules until the 1st of the next month.",
  },
  {
    q: "Can I change plans?",
    a: "Yes, at any time, from the billing page in Settings. Moving between plans or between monthly and yearly is prorated, so you only pay for what you use.",
  },
  {
    q: "Is there a trial?",
    a: `Yes. Team and Business come with ${TRIAL_DAYS} days free the first time a team upgrades.`,
  },
  {
    q: "Do prices include VAT?",
    a: "Prices are in pounds (GBP) and exclude VAT. Where VAT applies, it’s added at checkout.",
  },
  {
    q: "Can I cancel?",
    a: "Yes. Your plan runs to the end of the period you’ve paid for, then the team goes back to Free and keeps all its data. Everyone already in stays in; you can’t add testers, managers or products beyond Free’s limits until you upgrade again.",
  },
];

export default function PricingPage() {
  const [interval, setPeriod] = useState<Interval>("month");
  return (
    <SitePage here="pricing">
      <Band className="pr-hero" label="Pricing">
        <Kicker n="01">Pricing</Kicker>
        <h1>Unlimited testers,<br />on every paid plan</h1>
        <p className="lede">Invite your whole team and your client’s too. Testers and developers never cost a thing on a paid plan. You pay for the products you test, the notes AI reads, and the managers who decide.</p>
        <div className="pr-toggle" role="radiogroup" aria-label="Billing period">
          <button role="radio" aria-checked={interval === "month"} className={interval === "month" ? "on" : ""} onClick={() => setPeriod("month")}>Monthly</button>
          <button role="radio" aria-checked={interval === "year"} className={interval === "year" ? "on" : ""} onClick={() => setPeriod("year")}>
            Yearly{FREE_MONTHS > 0 && <span>{FREE_MONTHS} months free</span>}
          </button>
        </div>
      </Band>

      <Band className="pr-cards-band" label="Plans">
        <div className="pr-cards">
        {PLANS.map((p) => (
          <article key={p.id} className={`pr-card${p.id === "team" ? " pick" : ""}`}>
            <div className="pr-card-head">
              <h2>{p.name}</h2>
              {p.id === "team" && <span className="pr-tag">Most teams pick this</span>}
            </div>
            <p className="pr-blurb">{p.blurb}</p>
            <Price p={p} interval={interval} />
            <Cta p={p} interval={interval} />
            <ul className="pr-feats">
              {p.features.map((f) => <li key={f}><Check size={14} aria-hidden />{f}</li>)}
            </ul>
          </article>
        ))}
        </div>
      </Band>

      <Band className="pr-compare" label="Compare plans">
        <Kicker n="02">Every limit</Kicker>
        <h2 id="compare">Compare plans</h2>
        <table className="pr-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr">Feature</span></th>
              {PLANS.map((p) => (
                <th key={p.id} scope="col">
                  <b>{p.name}</b>
                  <span>{custom(p) ? `From ${money(p.yearly ?? 0)} a month` : p.monthly ? `${money(interval === "year" ? p.yearly ?? p.monthly : p.monthly)} a month` : "£0"}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {PLANS.map((p) => <td key={p.id}><Cell v={r.value(p)} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>

        {/* On a phone, one list per plan instead of a table too wide to read. */}
        <div className="pr-stack">
          {PLANS.map((p) => (
            <div key={p.id} className="pr-stack-plan">
              <h3>{p.name}</h3>
              <dl>
                {ROWS.map((r) => (
                  <div key={r.label}><dt>{r.label}</dt><dd><Cell v={r.value(p)} /></dd></div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Band>

      <Band className="pr-faq" label="Questions">
        <div><Kicker n="03">FAQ</Kicker><h2 id="faq">Questions</h2></div>
        <div className="pr-faq-list">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Band>

      <Band className="site-cta" label="Get started">
        <Bun mood="look" size={88} />
        <h2>Start with your next test cycle.</h2>
        <p className="lede">Free for up to {fmtLimit(PLANS[0]!.testers)} testers.</p>
        <div className="site-hero-cta">
          <Link href="/signup" className="site-btn lg">Start free</Link>
          <a href={ENTERPRISE_MAIL} className="site-btn ghost lg">Talk to us <ArrowRight size={14} /></a>
        </div>
      </Band>
    </SitePage>
  );
}
