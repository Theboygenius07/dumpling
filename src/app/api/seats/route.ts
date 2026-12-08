import { access } from "@/lib/access";
import { AuthError, ROLES, addMember, invite, inviteByToken, invitesOf, membersOf, removeMember, revokeInvite, usersById, type Role } from "@/lib/auth";
import { appUrl } from "@/lib/billing";
import { inviteMail } from "@/lib/mail";
import { workspaceRefs } from "@/lib/store";
import { syncSeatsQuietly } from "@/lib/billing";
import { DEMO_TEAM, LimitError, checkManagerRoom, checkTesterRoom, effectivePlan, isAdmin, limitResponse, managersOf, teamOf, testersOf, type Team } from "@/lib/teams";

export const dynamic = "force-dynamic";

// Everyone in the team, across all its products: the seats. One person is one
// seat however many products they're in. People cost nothing on paid plans, so
// this page is about who can see what, not about counting.

async function managesIn(t: Team, userId: string) {
  const out: string[] = [];
  for (const ws of t.workspaces) if ((await membersOf(ws)).some((m) => m.userId === userId && m.role === "manager")) out.push(ws);
  return out;
}

export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const t = await teamOf(a.ws);
  const products = t.id === DEMO_TEAM ? await workspaceRefs([a.ws]) : await workspaceRefs(t.workspaces);
  const roles = new Map<string, Record<string, Role>>();
  const invites: { token: string; ws: string; email: string; role: Role; createdAt: string }[] = [];
  for (const p of products) {
    for (const m of await membersOf(p.id)) roles.set(m.userId, { ...(roles.get(m.userId) ?? {}), [p.id]: m.role });
    for (const i of await invitesOf(p.id)) invites.push({ token: i.token, ws: p.id, email: i.email, role: i.role, createdAt: i.createdAt });
  }
  const users = await usersById([...roles.keys()]);
  const people = users
    .filter((u) => !u.email.endsWith("@demo.dumpling"))
    .map((u) => ({ ...u, roles: roles.get(u.id)!, admin: isAdmin(t, u.id), owner: t.ownerId === u.id, you: u.id === a.user.id }))
    .sort((x, y) => Number(y.owner) - Number(x.owner) || Number(y.admin) - Number(x.admin) || x.name.localeCompare(y.name));
  const has = (r: Role) => people.filter((p) => Object.values(p.roles).includes(r)).length;
  const plan = effectivePlan(t);
  const tested = t.id === DEMO_TEAM ? { count: has("tester") } : await testersOf(t);
  const managed = t.id === DEMO_TEAM ? { count: has("manager") } : await managersOf(t);
  return Response.json({
    team: { name: t.name, demo: t.id === DEMO_TEAM, domain: t.domain ?? null, joinPolicy: t.joinPolicy ?? "off" },
    products,
    people,
    invites,
    seats: { people: people.length, managers: has("manager"), developers: has("developer"), testers: has("tester"), invited: invites.length, testerCount: tested.count, testerCap: plan.testers === Infinity ? null : plan.testers, plan: plan.name,
      managerCount: managed.count, managersIncluded: plan.managers === Infinity ? null : plan.managers, extraManager: plan.extraManager, interval: t.interval },
    canEdit: isAdmin(t, a.user.id) ? products.map((p) => p.id) : await managesIn(t, a.user.id),
    admin: isAdmin(t, a.user.id),
  });
}

type Body =
  | { action: "role"; userId: string; ws: string; role: Role | null }
  | { action: "remove"; userId: string }
  | { action: "invite"; email: string; role: Role; workspaces: string[] }
  | { action: "revoke"; token: string };

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const t = await teamOf(a.ws);
  if (t.id === DEMO_TEAM) return Response.json({ message: "The demo’s team can’t be changed. Start your own team to try this." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Body | null;
  const editable = isAdmin(t, a.user.id) ? t.workspaces : await managesIn(t, a.user.id);
  try {
    if (b?.action === "role") {
      if (!editable.includes(b.ws)) throw new AuthError("You can only change people in products you manage.");
      if (b.role && !ROLES.includes(b.role)) throw new AuthError("That isn’t a role.");
      if (b.userId === a.user.id && b.role !== "manager") throw new AuthError("Ask another manager to change your own role.");
      const now = (await membersOf(b.ws)).find((m) => m.userId === b.userId)?.role ?? null;
      if (b.role === "tester" && now !== "tester") {
        const { users } = await testersOf(t);
        if (!users.has(b.userId)) await checkTesterRoom(t, 1);
      }
      if (b.role === "manager" && now !== "manager") await checkManagerRoom(t, { userId: b.userId });
      if (b.role) await addMember(b.ws, b.userId, b.role);
      else if (now) await removeMember(b.ws, b.userId);
      await syncSeatsQuietly(t);
      return Response.json({ ok: true });
    }
    if (b?.action === "remove") {
      if (!isAdmin(t, a.user.id)) throw new AuthError("Only the team’s admins can remove someone from every product.");
      if (b.userId === a.user.id) throw new AuthError("You can’t remove yourself. Ask another admin.");
      if (b.userId === t.ownerId) throw new AuthError("The owner can’t be removed. Pass ownership on first.");
      for (const ws of t.workspaces) if ((await membersOf(ws)).some((m) => m.userId === b.userId)) await removeMember(ws, b.userId);
      await syncSeatsQuietly(t);
      return Response.json({ ok: true });
    }
    if (b?.action === "invite") {
      const email = (b.email ?? "").trim().toLowerCase();
      const into = (b.workspaces ?? []).filter((w) => editable.includes(w));
      if (!into.length) throw new AuthError("Pick at least one product.");
      if (!ROLES.includes(b.role)) throw new AuthError("That isn’t a role.");
      if (b.role === "tester") {
        const { emails } = await testersOf(t);
        if (!emails.has(email)) await checkTesterRoom(t, 1);
      }
      if (b.role === "manager") await checkManagerRoom(t, { email });
      const names = await workspaceRefs(into);
      let token: string | undefined;
      let joined = false;
      for (const ws of into) {
        const out = await invite(ws, email, b.role);
        token ??= out.token;
        joined ||= out.joined;
      }
      const url = token ? `${appUrl(req)}/signup?invite=${token}` : `${appUrl(req)}/signin`;
      if (b.role === "manager") await syncSeatsQuietly(t);
      const mail = await inviteMail(email, a.user.name, names.map((n) => n.name).join(", "), b.role, url);
      return Response.json({ ok: true, joined, token, emailed: mail.sent });
    }
    if (b?.action === "revoke") {
      const i = await inviteByToken(b.token ?? "");
      if (!i || !editable.includes(i.ws)) throw new AuthError("That invitation isn’t yours to withdraw.");
      await revokeInvite(i.ws, i.token);
      await syncSeatsQuietly(t);
      return Response.json({ ok: true });
    }
    throw new AuthError("Nothing to do.");
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    return Response.json({ message: e instanceof AuthError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
