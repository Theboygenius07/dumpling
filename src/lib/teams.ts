import { randomBytes } from "node:crypto";
import { db } from "./docs";
import { invitesOf, membersOf } from "./auth";
import { isDemo } from "./store";
import { DEMO_AI_NOTES, planOf, type Interval, type Plan, type PlanId } from "./plans";

// A team is the company: it owns the workspaces (one per product), pays, and
// holds the limits. People join workspaces; a team's admins look after billing.
//   teams/<id>        the team, its plan and its Stripe ids
//   wsteam/<ws>       which team a workspace belongs to
//   userteams/<user>  the teams a person administers
//   usage/<team>:<YYYY-MM>  AI notes used this month
//   domains/<domain>  which team people at a company domain can ask to join (see joins.ts)

export type BillingStatus = "none" | "trialing" | "active" | "past_due" | "canceled" | "incomplete";

export type Team = {
  id: string;
  name: string;
  ownerId: string | null;
  admins: string[];
  workspaces: string[];
  plan: PlanId;
  interval: Interval | null;
  status: BillingStatus;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  billingEmail: string | null;
  createdAt: string;
  /** The company domain people can find the team by, e.g. "acme.com". Claimed by an admin with an address there. */
  domain?: string | null;
  /** "request": people at the domain may ask to join, and a manager approves each one. */
  joinPolicy?: "off" | "request";
  /** Manager seats beyond the plan's included ones, as last billed. */
  extraManagers?: number;
};

export const DEMO_TEAM = "team_demo";
export class LimitError extends Error {
  constructor(message: string, public limit: { kind: "testers" | "managers" | "workspaces" | "integrations" | "ai" | "export" | "api"; max: number; plan: PlanId }) {
    super(message);
  }
}
/** What a route sends back when a plan limit is reached: the interface offers an upgrade. */
export const limitResponse = (e: LimitError) => Response.json({ message: e.message, upgrade: true, limit: e.limit }, { status: 402 });

const month = (d = new Date()) => d.toISOString().slice(0, 7);

function demoTeam(): Team {
  return { id: DEMO_TEAM, name: "chalk demo", ownerId: null, admins: [], workspaces: [], plan: "team", interval: null, status: "active", stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, trialEnd: null, billingEmail: null, createdAt: "2026-01-01T00:00:00.000Z" };
}

export async function getTeam(id: string): Promise<Team | null> {
  if (id === DEMO_TEAM) return demoTeam();
  return db().get<Team>("teams", id);
}

export async function saveTeam(t: Team) {
  if (t.id === DEMO_TEAM) return;
  await db().put("teams", t.id, t);
}

export async function createTeam(name: string, ownerId: string | null, billingEmail: string | null = null): Promise<Team> {
  const t: Team = {
    id: `team_${randomBytes(5).toString("hex")}`,
    name: name.trim().slice(0, 60) || "My team",
    ownerId,
    admins: ownerId ? [ownerId] : [],
    workspaces: [],
    plan: "free",
    interval: null,
    status: "none",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    trialEnd: null,
    billingEmail,
    createdAt: new Date().toISOString(),
  };
  await db().tx(async (tx) => {
    await tx.put("teams", t.id, t);
    if (ownerId) {
      const u = (await tx.get<{ teams: string[] }>("userteams", ownerId)) ?? { teams: [] };
      if (!u.teams.includes(t.id)) u.teams.push(t.id);
      await tx.put("userteams", ownerId, u);
    }
  });
  return t;
}

export async function addAdmin(teamId: string, userId: string) {
  await db().tx(async (tx) => {
    const t = await tx.get<Team>("teams", teamId);
    if (!t) return;
    if (!t.admins.includes(userId)) t.admins.push(userId);
    await tx.put("teams", teamId, t);
    const u = (await tx.get<{ teams: string[] }>("userteams", userId)) ?? { teams: [] };
    if (!u.teams.includes(teamId)) u.teams.push(teamId);
    await tx.put("userteams", userId, u);
  });
}

export async function removeAdmin(teamId: string, userId: string) {
  await db().tx(async (tx) => {
    const t = await tx.get<Team>("teams", teamId);
    if (!t) return;
    if (t.ownerId === userId) throw new Error("The owner can’t be removed. Pass ownership on first.");
    t.admins = t.admins.filter((x) => x !== userId);
    await tx.put("teams", teamId, t);
    const u = (await tx.get<{ teams: string[] }>("userteams", userId)) ?? { teams: [] };
    await tx.put("userteams", userId, { teams: u.teams.filter((x) => x !== teamId) });
  });
}

export async function teamsOf(userId: string): Promise<Team[]> {
  const ids = (await db().get<{ teams: string[] }>("userteams", userId))?.teams ?? [];
  const out: Team[] = [];
  for (const id of ids) {
    const t = await getTeam(id);
    if (t) out.push(t);
  }
  return out;
}

export async function linkWorkspace(ws: string, teamId: string) {
  await db().tx(async (tx) => {
    await tx.put("wsteam", ws, { team: teamId });
    const t = await tx.get<Team>("teams", teamId);
    if (t && !t.workspaces.includes(ws)) {
      t.workspaces.push(ws);
      await tx.put("teams", teamId, t);
    }
  });
}

export async function unlinkWorkspace(ws: string) {
  const id = (await db().get<{ team: string }>("wsteam", ws))?.team;
  await db().tx(async (tx) => {
    await tx.del("wsteam", ws);
    if (!id) return;
    const t = await tx.get<Team>("teams", id);
    if (t) {
      t.workspaces = t.workspaces.filter((x) => x !== ws);
      await tx.put("teams", id, t);
    }
  });
}

/** Which team a workspace belongs to. Workspaces made before teams existed get one, owned by their first manager. */
export async function teamIdOf(ws: string): Promise<string> {
  if (isDemo(ws)) return DEMO_TEAM;
  const hit = await db().get<{ team: string }>("wsteam", ws);
  if (hit) return hit.team;
  const manager = (await membersOf(ws)).find((m) => m.role === "manager")?.userId ?? null;
  const meta = await db().get<{ name: string }>("wsmeta", ws);
  const t = await createTeam(meta?.name ?? "My team", manager);
  await linkWorkspace(ws, t.id);
  return t.id;
}

export async function teamOf(ws: string): Promise<Team> {
  return (await getTeam(await teamIdOf(ws)))!;
}

/** The plan a team is actually on: a lapsed or unpaid subscription falls back to Free. */
export function effectivePlan(t: Team): Plan {
  if (t.id === DEMO_TEAM) return planOf("team");
  if (t.plan === "enterprise") return planOf("enterprise");
  if (t.plan !== "free" && ["active", "trialing", "past_due"].includes(t.status)) return planOf(t.plan);
  return planOf("free");
}

export const isAdmin = (t: Team, userId: string) => t.ownerId === userId || t.admins.includes(userId);

// ---------- usage and limits ----------

export async function usageOf(teamId: string): Promise<{ month: string; aiNotes: number }> {
  const m = month();
  const u = await db().get<{ aiNotes: number }>("usage", `${teamId}:${m}`);
  return { month: m, aiNotes: u?.aiNotes ?? 0 };
}

export async function chargeAi(teamId: string, n = 1) {
  const key = `${teamId}:${month()}`;
  await db().tx(async (tx) => {
    const u = (await tx.get<{ aiNotes: number }>("usage", key)) ?? { aiNotes: 0 };
    u.aiNotes += n;
    await tx.put("usage", key, u);
  });
}

/** Testers counted against the plan: people with the tester role in any of the team's workspaces, and invitations waiting for one. */
export async function testersOf(t: Team): Promise<{ count: number; emails: Set<string>; users: Set<string> }> {
  const users = new Set<string>();
  const emails = new Set<string>();
  for (const ws of t.workspaces) {
    for (const m of await membersOf(ws)) if (m.role === "tester") users.add(m.userId);
    for (const i of await invitesOf(ws)) if (i.role === "tester") emails.add(i.email);
  }
  return { count: users.size + emails.size, users, emails };
}

export async function checkTesterRoom(t: Team, adding: number) {
  const plan = effectivePlan(t);
  if (plan.testers === Infinity || adding <= 0) return;
  const { count } = await testersOf(t);
  if (count + adding > plan.testers) {
    throw new LimitError(
      `${plan.name} includes ${plan.testers.toLocaleString("en-GB")} testers and ${t.name} has ${count}. Upgrade to add more.`,
      { kind: "testers", max: plan.testers, plan: plan.id },
    );
  }
}

/** Manager seats in use: people who manage any of the team's products, and manager invitations waiting. */
export async function managersOf(t: Team): Promise<{ count: number; users: Set<string>; emails: Set<string> }> {
  const users = new Set<string>();
  const emails = new Set<string>();
  for (const ws of t.workspaces) {
    for (const m of await membersOf(ws)) if (m.role === "manager") users.add(m.userId);
    for (const i of await invitesOf(ws)) if (i.role === "manager") emails.add(i.email);
  }
  return { count: users.size + emails.size, users, emails };
}

/**
 * Before someone new becomes a manager. Within the included seats, always fine.
 * Beyond them, Free asks for an upgrade; paid plans add a seat at the plan's
 * flat price, which syncSeats then bills.
 */
export async function checkManagerRoom(t: Team, adding: { userId?: string; email?: string }) {
  if (t.id === DEMO_TEAM) return;
  const plan = effectivePlan(t);
  if (plan.managers === Infinity) return;
  const now = await managersOf(t);
  if ((adding.userId && now.users.has(adding.userId)) || (adding.email && now.emails.has(adding.email))) return;
  if (now.count + 1 <= plan.managers || plan.extraManager) return;
  throw new LimitError(
    `${plan.name} includes ${plan.managers} managers and ${t.name} has ${now.count}. Upgrade to add more; testers and developers stay free.`,
    { kind: "managers", max: plan.managers, plan: plan.id },
  );
}

/** How many manager seats a team pays for on top of its plan, right now. */
export async function extraSeatsOf(t: Team, as?: PlanId): Promise<number> {
  if (t.id === DEMO_TEAM) return 0;
  const plan = as ? planOf(as) : effectivePlan(t);
  if (!plan.extraManager || plan.managers === Infinity) return 0;
  return Math.max(0, (await managersOf(t)).count - plan.managers);
}

export async function checkWorkspaceRoom(t: Team) {
  const plan = effectivePlan(t);
  if (plan.workspaces === Infinity) return;
  if (t.workspaces.length >= plan.workspaces) {
    throw new LimitError(
      `${plan.name} includes ${plan.workspaces} ${plan.workspaces === 1 ? "product" : "products"}. Upgrade to test another one.`,
      { kind: "workspaces", max: plan.workspaces, plan: plan.id },
    );
  }
}

export function checkIntegrations(t: Team) {
  const plan = effectivePlan(t);
  if (!plan.integrations) throw new LimitError("GitHub, Jira, Linear, Azure DevOps and Slack come with the Team plan. Upgrade to send tickets straight there.", { kind: "integrations", max: 0, plan: plan.id });
}

/** May this workspace use the AI right now, and how much of the month's allowance is left? */
export async function aiAllowance(ws: string): Promise<{ teamId: string; allowed: boolean; used: number; cap: number; reason: "ok" | "free" | "spent" | "nokey" }> {
  const teamId = await teamIdOf(ws);
  const t = await getTeam(teamId);
  const cap = teamId === DEMO_TEAM ? DEMO_AI_NOTES : t ? effectivePlan(t).aiNotes : 0;
  const { aiNotes: used } = await usageOf(teamId);
  if (!process.env.OPENAI_API_KEY) return { teamId, allowed: false, used, cap, reason: "nokey" };
  if (cap === 0) return { teamId, allowed: false, used, cap, reason: "free" };
  if (used >= cap) return { teamId, allowed: false, used, cap, reason: "spent" };
  return { teamId, allowed: true, used, cap, reason: "ok" };
}
