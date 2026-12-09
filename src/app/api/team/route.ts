import { teamAccess } from "@/lib/access";
import { domainOf, isWorkEmail } from "@/lib/domains";
import { setDomainJoin } from "@/lib/joins";
import { membersOf, usersById } from "@/lib/auth";
import { billingMode, invoicesOf } from "@/lib/billing";
import { mailOn } from "@/lib/mail";
import { PLANS } from "@/lib/plans";
import { workspaceRefs } from "@/lib/store";
import { DEMO_TEAM, addAdmin, effectivePlan, isAdmin, managersOf, removeAdmin, saveTeam, testersOf, usageOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/**
 * The team behind the current product: plan, limits, what's used, who looks after
 * billing. Someone in no team at all gets `{ team: null }`, so the app can say so.
 */
export async function GET(req: Request) {
  const a = await teamAccess(req, "view");
  if (a instanceof Response) {
    if (a.status === 401) return a;
    return Response.json({ team: null });
  }
  const t = a.team;
  const plan = effectivePlan(t);
  const admin = isAdmin(t, a.user.id) || (t.id === DEMO_TEAM && a.role === "manager");
  const [testers, managers, usage, workspaces, admins] = await Promise.all([
    t.id === DEMO_TEAM ? Promise.resolve({ count: 6 }) : testersOf(t),
    t.id === DEMO_TEAM ? Promise.resolve({ count: 1 }) : managersOf(t),
    usageOf(t.id),
    workspaceRefs(t.workspaces),
    usersById(t.admins),
  ]);
  return Response.json({
    team: { id: t.id, name: t.name, demo: t.id === DEMO_TEAM, plan: t.plan, interval: t.interval, status: t.status, currentPeriodEnd: t.currentPeriodEnd, cancelAtPeriodEnd: t.cancelAtPeriodEnd, trialEnd: t.trialEnd, billingEmail: admin ? t.billingEmail : null, ownerId: t.ownerId, domain: t.domain ?? null, joinPolicy: t.joinPolicy ?? "off" },
    // Joining by company domain can only ever use the admin's own domain.
    myDomain: isWorkEmail(a.user.email) ? domainOf(a.user.email) : null,
    plan,
    plans: PLANS,
    usage: { testers: testers.count, managers: managers.count, extraManagers: t.extraManagers ?? 0, workspaces: t.id === DEMO_TEAM ? 1 : t.workspaces.length, aiNotes: usage.aiNotes, month: usage.month },
    workspaces,
    admins,
    admin,
    billing: billingMode(),
    mail: mailOn(),
    ai: !!process.env.OPENAI_API_KEY,
    invoices: admin && t.id !== DEMO_TEAM ? await invoicesOf(t) : [],
  });
}

type Body = { name?: string; billingEmail?: string; addAdmin?: string; removeAdmin?: string; joinByDomain?: boolean };

export async function POST(req: Request) {
  const a = await teamAccess(req, "manage");
  if (a instanceof Response) return a;
  const t = a.team;
  if (t.id === DEMO_TEAM) return Response.json({ message: "The demo’s team can’t be changed. Start your own team to try billing." }, { status: 403 });
  if (!isAdmin(t, a.user.id)) return Response.json({ message: "Only the team’s admins can change this." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Body | null;
  try {
    if (b?.name !== undefined) {
      if (!b.name.trim()) throw new Error("Give the team a name.");
      t.name = b.name.trim().slice(0, 60);
    }
    if (b?.billingEmail !== undefined) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.billingEmail.trim())) throw new Error("That doesn’t look like an email address.");
      t.billingEmail = b.billingEmail.trim().toLowerCase();
    }
    await saveTeam(t);
    if (b?.addAdmin) {
      const manages = await Promise.all(t.workspaces.map(async (ws) => (await membersOf(ws)).some((m) => m.userId === b.addAdmin && m.role === "manager")));
      if (!manages.some(Boolean)) throw new Error("Make them a manager of one of the team’s products first.");
      await addAdmin(t.id, b.addAdmin);
    }
    if (b?.removeAdmin) await removeAdmin(t.id, b.removeAdmin);
    if (typeof b?.joinByDomain === "boolean") await setDomainJoin(t, a.user, b.joinByDomain);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ message: (e as Error).message }, { status: 400 });
  }
}
