"use client";
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { Check, Minus } from "lucide-react";
import { PLANS, TRIAL_DAYS, fmtLimit, type Plan } from "@/lib/plans";
import { contactHref } from "@/lib/contact";
import { FREE_MONTHS, each, money, notes, priceLine, products } from "./plan-words";

// The plans: a monthly or yearly switch over 4 cards, and the table that
// compares them on the pricing page. Every number comes from PLANS.

const MAIL = contactHref("Dumpling Enterprise");

/** Who each plan is for, in one line. */
const BLURB: Record<Plan["id"], string> = {
  free: "For your first test cycle.",
  team: "For a product team testing every release.",
  business: "For companies and agencies testing several products at once.",
  enterprise: "For organisations with their own rules.",
};

/** Whether the switch is on yearly, for anything shown under the cards. */
const Yearly = createContext(false);

function lines(p: Plan, yearly: boolean): string[] {
  switch (p.id) {
    case "free":
      return [`${p.testers} testers and ${p.managers} managers`, products(p.workspaces), "Guided test runs and release sign-off", "Feedback button with screenshots and logs", "Duplicates grouped by rules, not AI"];
    case "team":
      return ["Unlimited testers and developers", `${p.managers} managers included, then ${each(p, yearly)} a month each`, products(p.workspaces), `${notes(p)} AI-read notes a month`, "Two-way sync with GitHub, Jira, Linear and Azure DevOps", "Session replay, plus feedback from Slack, Intercom, Zendesk, email and webhooks"];
    case "business":
      return ["Everything in Team", `${p.managers} managers included, then ${each(p, yearly)} a month each`, products(p.workspaces), `${notes(p)} AI-read notes a month`, "Export the decision log", "Priority support"];
    default:
      return ["Everything in Business", "Unlimited managers and products", `${notes(p)} AI-read notes a month`, "Invoicing and a security review", "A named contact"];
  }
}

function Price({ p, yearly }: { p: Plan; yearly: boolean }) {
  if (p.monthly === null) {
    return <><p className="lp-pr-price"><span className="lp-pr-from">From</span><b>{money(p.yearly ?? 0)}</b><span>a month</span></p><p className="lp-pr-bill">Billed yearly</p></>;
  }
  if (!p.monthly) return <><p className="lp-pr-price"><b>{money(0)}</b></p><p className="lp-pr-bill">No card needed</p></>;
  const y = p.yearly ?? p.monthly;
  return (
    <>
      <p className="lp-pr-price"><b>{money(yearly ? y : p.monthly)}</b><span>a month</span></p>
      <p className="lp-pr-bill">{yearly ? `Billed yearly, ${money(y * 12)} a year` : `${money(y)} a month billed yearly`}</p>
    </>
  );
}

function Action({ p, yearly }: { p: Plan; yearly: boolean }) {
  if (p.monthly === null) return <a className="lp-btn ghost" href={MAIL}>Talk to us</a>;
  if (!p.monthly) return <Link className="lp-btn ghost" href="/signup">Start free</Link>;
  return <Link className={p.id === "team" ? "lp-btn" : "lp-btn ghost"} href={`/signup?plan=${p.id}&interval=${yearly ? "year" : "month"}`}>Start {TRIAL_DAYS}-day free trial</Link>;
}

/** The switch and the 4 cards. Whatever comes in as children shows under them and
    can read the switch with useContext(Yearly), through Compare. */
export function Plans({ pics, bloom, children }: { pics: Record<string, React.ReactNode>; bloom?: React.ReactNode; children?: React.ReactNode }) {
  const [yearly, setYearly] = useState(false);
  return (
    <Yearly.Provider value={yearly}>
      <div className="lp-pr-switch" role="group" aria-label="Billing period">
        <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
        <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly · {FREE_MONTHS} months free</button>
      </div>
      <div className="lp-pr-cards">
        {bloom}
        {PLANS.map((p) => (
          <article key={p.id} className="lp-pr-card" data-plan={p.id} aria-labelledby={`pr-${p.id}`}>
            {pics[p.id]}
            <h3 id={`pr-${p.id}`} className="lp-pr-name">{p.name}</h3>
            <Price p={p} yearly={yearly} />
            <p className="lp-pr-blurb">{BLURB[p.id]}</p>
            <Action p={p} yearly={yearly} />
            <ul className="lp-pr-list">
              {lines(p, yearly).map((l) => <li key={l}><Check size={15} strokeWidth={2.2} aria-hidden />{l}</li>)}
            </ul>
          </article>
        ))}
      </div>
      <p className="lp-pr-foot">Prices in GBP, excluding VAT. The {TRIAL_DAYS}-day trial applies the first time a team upgrades.</p>
      {children}
    </Yearly.Provider>
  );
}

type Cell = string | boolean;
type Row = { label: string; value: (p: Plan, yearly: boolean) => Cell };
const GROUPS: { name: string; rows: Row[] }[] = [
  {
    name: "People",
    rows: [
      { label: "Testers", value: (p) => fmtLimit(p.testers) },
      { label: "Developers", value: () => "Unlimited" },
      { label: "Managers included", value: (p) => fmtLimit(p.managers) },
      { label: "Extra managers", value: (p, y) => (p.extraManager ? `${each(p, y)} a month each` : p.managers === Infinity ? "Included" : false) },
    ],
  },
  {
    name: "Usage",
    rows: [
      { label: "Products", value: (p) => fmtLimit(p.workspaces) },
      { label: "AI-read notes a month", value: (p) => (p.aiNotes ? notes(p) : "Rules only") },
      { label: "Drafted tickets and follow-up questions", value: (p) => (p.aiNotes ? true : "By rules") },
    ],
  },
  {
    name: "Testing",
    rows: [
      { label: "Guided test runs", value: () => true },
      { label: "Retests when a fix lands", value: () => true },
      { label: "Release sign-off and report", value: () => true },
    ],
  },
  {
    name: "Feedback",
    rows: [
      { label: "Feedback button with screenshots and logs", value: () => true },
      { label: "Session replay", value: (p) => p.replay },
      { label: "From Slack, Intercom, Zendesk, Typeform, email and webhooks", value: (p) => p.api },
      { label: "Intake API and CSV import", value: (p) => p.api },
    ],
  },
  {
    name: "Trackers",
    rows: [
      { label: "Two-way GitHub, Jira, Linear and Azure DevOps", value: (p) => p.integrations },
      { label: "Slack alerts", value: (p) => p.integrations },
    ],
  },
  {
    name: "Records and support",
    rows: [
      { label: "Decision log export", value: (p) => p.auditExport },
      { label: "Support", value: (p) => p.support },
    ],
  },
];

function Mark({ v }: { v: Cell }) {
  if (v === true) return <Check size={16} strokeWidth={2.2} className="lp-cmp-yes" aria-label="Included" />;
  if (v === false) return <Minus size={16} strokeWidth={1.6} className="lp-cmp-no" aria-label="Not included" />;
  return <>{v}</>;
}

/** Every plan side by side. Extra managers' price follows the switch above. */
export function Compare() {
  const yearly = useContext(Yearly);
  return (
    <div className="lp-cmp">
      <h2 id="compare-h" className="lp-cmp-h">Compare plans</h2>
      <div className="lp-cmp-box" role="region" aria-labelledby="compare-h" tabIndex={0}>
        <table>
          <colgroup><col className="is-k" />{PLANS.map((p) => <col key={p.id} />)}</colgroup>
          <thead>
            <tr><td />{PLANS.map((p) => <th key={p.id} scope="col"><b>{p.name}</b><span>{priceLine(p, yearly)}</span></th>)}</tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g.name}>
              <tr className="lp-cmp-group"><th scope="rowgroup" colSpan={PLANS.length + 1}><span>{g.name}</span></th></tr>
              {g.rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  {PLANS.map((p) => <td key={p.id}><Mark v={r.value(p, yearly)} /></td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
