// Dumpling's plans. One file, so the pricing page, the billing settings and the
// server's limits can never disagree.
//
// Plans are shaped by products, AI-read notes and manager seats. Testers and
// developers never cost anything on a paid plan: UAT means inviting a client's
// whole team, and developers only receive tickets. Managers, the people who
// review and decide, are seats: each plan includes some, and paid plans can add
// more at a flat price each. Free caps testers at 25 and managers at 3, so a
// first cycle costs nothing. Paid plans include AI up to a monthly number of
// notes; the free plan reads notes with plain rules, which cost nothing to run.

export type PlanId = "free" | "team" | "business" | "enterprise";
export type Interval = "month" | "year";

export type Plan = {
  id: PlanId;
  name: string;
  blurb: string;
  /** GBP per month, billed monthly. null = talk to us. */
  monthly: number | null;
  /** GBP per month when billed yearly. */
  yearly: number | null;
  testers: number; // Infinity = no limit
  /** Manager seats included. Developers are always free and unlimited. */
  managers: number;
  /** GBP a month for each manager beyond those included; null = can't add more (upgrade instead). */
  extraManager: { monthly: number; yearly: number } | null;
  workspaces: number;
  aiNotes: number; // AI-read notes per month; 0 = plain rules only
  integrations: boolean; // two-way GitHub, Jira, Linear, Azure DevOps, and Slack
  api: boolean; // the server-side intake API and connected apps (the widget is on every plan)
  replay: boolean; // session replay from the widget (screenshots and logs are on every plan)
  auditExport: boolean; // download the decision log
  support: string;
  features: string[];
};

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    blurb: "For your first test cycle.",
    monthly: 0,
    yearly: 0,
    testers: 25,
    managers: 3,
    extraManager: null,
    workspaces: 1,
    aiNotes: 0,
    integrations: false,
    api: false,
    replay: false,
    auditExport: false,
    support: "Email, slower replies",
    features: ["25 testers, 3 managers, 1 product", "Guided test runs and release sign-off", "Feedback widget with screenshots and logs", "Duplicates, drafted tickets and follow-up questions by plain rules", "Copy tickets anywhere"],
  },
  {
    id: "team",
    name: "Team",
    blurb: "For a product team running UAT every release.",
    monthly: 69,
    yearly: 57.5,
    testers: Infinity,
    managers: 3,
    extraManager: { monthly: 15, yearly: 12.5 },
    workspaces: 3,
    aiNotes: 1500,
    integrations: true,
    api: true,
    replay: true,
    auditExport: false,
    support: "Email support",
    features: ["Unlimited testers and developers", "3 managers, then £15 a month each", "3 products, 1,500 AI-read notes a month", "Two-way GitHub, Jira, Linear and Azure DevOps", "Session replay, Slack, Intercom and Zendesk"],
  },
  {
    id: "business",
    name: "Business",
    blurb: "For companies and agencies testing several products at once.",
    monthly: 249,
    yearly: 207.5,
    testers: Infinity,
    managers: 10,
    extraManager: { monthly: 15, yearly: 12.5 },
    workspaces: 10,
    aiNotes: 5000,
    integrations: true,
    api: true,
    replay: true,
    auditExport: true,
    support: "Priority support",
    features: ["Unlimited testers and developers", "10 managers, then £15 a month each", "10 products, 5,000 AI-read notes a month", "Export the decision log and priority support", "Everything in Team"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    blurb: "For organisations with their own rules.",
    monthly: null,
    yearly: 599,
    testers: Infinity,
    managers: Infinity,
    extraManager: null,
    workspaces: Infinity,
    aiNotes: 15000,
    integrations: true,
    api: true,
    replay: true,
    auditExport: true,
    support: "A named contact",
    features: ["Unlimited managers, testers and products", "15,000+ AI-read notes a month", "Invoicing and a security review", "A named contact", "Everything in Business"],
  },
];

export const planOf = (id: string | null | undefined): Plan => PLANS.find((p) => p.id === id) ?? PLANS[0]!;
export const PAID: PlanId[] = ["team", "business"];
export const isPaid = (id: PlanId) => PAID.includes(id) || id === "enterprise";

/** Stripe prices are found by lookup key, so no price ids live in code or env. */
export const lookupKey = (plan: PlanId, interval: Interval) => `dumpling_${plan}_${interval}ly`;
export function fromLookupKey(key: string | null | undefined): { plan: PlanId; interval: Interval } | null {
  const m = key?.match(/^dumpling_(team|business)_(month|year)ly$/);
  return m ? { plan: m[1] as PlanId, interval: m[2] as Interval } : null;
}

/** Extra manager seats are one Stripe price per interval, found by lookup key like the plans. */
export const seatLookupKey = (interval: Interval) => `dumpling_manager_seat_${interval}ly`;

export const fmtLimit = (n: number) => (n === Infinity ? "Unlimited" : n.toLocaleString("en-GB"));
export const TRIAL_DAYS = 14;
/** The demo shares one small monthly AI allowance across every visitor's copy. */
export const DEMO_AI_NOTES = Number(process.env.DUMPLING_DEMO_AI_NOTES ?? 300);
