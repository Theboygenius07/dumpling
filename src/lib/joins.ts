import { randomBytes } from "node:crypto";
import { addMember, membersOf, type Role, type User } from "./auth";
import { db } from "./docs";
import { domainOf, isWorkEmail } from "./domains";
import { checkManagerRoom, checkTesterRoom, getTeam, isAdmin, saveTeam, type Team } from "./teams";

// Joining a team by company domain. Someone signs up with @acme.com, finds that
// Acme is already on Dumpling, and asks to join. A manager reviews every request
// and picks the role and the products; nobody gets in on their domain alone.
//   domains/<domain>   { team }   the one team a domain leads to
//   joinreqs/<id>      a request, waiting or decided

export type JoinRequest = {
  id: string;
  team: string;
  userId: string;
  email: string;
  name: string;
  note: string;
  at: string;
  status: "waiting" | "approved" | "declined" | "cancelled";
  decidedBy?: string;
  decidedAt?: string;
  role?: Role;
  workspaces?: string[];
};

export class JoinError extends Error {}

export async function teamForDomain(domain: string): Promise<Team | null> {
  if (!domain) return null;
  const hit = await db().get<{ team: string }>("domains", domain);
  const t = hit ? await getTeam(hit.team) : null;
  return t && t.domain === domain && t.joinPolicy === "request" ? t : null;
}

/** Turn joining by domain on or off. The domain is always the admin's own, so nobody can claim someone else's. */
export async function setDomainJoin(t: Team, by: User, on: boolean) {
  if (!isAdmin(t, by.id)) throw new JoinError("Only the team’s admins can change this.");
  const domain = domainOf(by.email);
  if (on) {
    if (!isWorkEmail(by.email)) throw new JoinError("This needs an admin with a company email address, not a personal one.");
    const claimed = await db().get<{ team: string }>("domains", domain);
    if (claimed && claimed.team !== t.id && (await getTeam(claimed.team))?.domain === domain)
      throw new JoinError(`Another team already uses @${domain}. Write to us and we’ll sort it out.`);
    await db().put("domains", domain, { team: t.id });
    t.domain = domain;
    t.joinPolicy = "request";
  } else {
    t.joinPolicy = "off";
    if (t.domain) await db().del("domains", t.domain);
    t.domain = null;
  }
  await saveTeam(t);
  return t;
}

async function inTeam(t: Team, userId: string) {
  for (const ws of t.workspaces) if ((await membersOf(ws)).some((m) => m.userId === userId)) return true;
  return false;
}

/** The team someone could ask to join, judged by their email, unless they're already in it. */
export async function teamFor(user: User): Promise<Team | null> {
  if (!isWorkEmail(user.email)) return null;
  const t = await teamForDomain(domainOf(user.email));
  if (!t || (await inTeam(t, user.id))) return null;
  return t;
}

const all = async () => (await db().list<JoinRequest>("joinreqs")).map((x) => x.data);

export async function myRequest(userId: string): Promise<JoinRequest | null> {
  return (await all()).filter((r) => r.userId === userId && r.status === "waiting").sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

export async function requestJoin(user: User, teamId: string, note: string): Promise<JoinRequest> {
  const t = await teamFor(user);
  if (!t || t.id !== teamId) throw new JoinError("That team isn’t taking requests from your address.");
  const open = await myRequest(user.id);
  if (open?.team === teamId) return open;
  if (open) await cancelRequest(user.id);
  const r: JoinRequest = { id: `jr_${randomBytes(6).toString("hex")}`, team: teamId, userId: user.id, email: user.email, name: user.name, note: note.trim().slice(0, 280), at: new Date().toISOString(), status: "waiting" };
  await db().put("joinreqs", r.id, r);
  return r;
}

export async function cancelRequest(userId: string) {
  const r = await myRequest(userId);
  if (!r) return;
  await db().put("joinreqs", r.id, { ...r, status: "cancelled", decidedAt: new Date().toISOString() });
}

export async function requestsFor(teamId: string): Promise<JoinRequest[]> {
  return (await all()).filter((r) => r.team === teamId && r.status === "waiting").sort((a, b) => a.at.localeCompare(b.at));
}

/** Admins, and managers of any of the team's products, review requests. */
export async function canReview(t: Team, userId: string): Promise<boolean> {
  if (isAdmin(t, userId)) return true;
  for (const ws of t.workspaces) if ((await membersOf(ws)).some((m) => m.userId === userId && m.role === "manager")) return true;
  return false;
}

export async function decide(id: string, by: User, approve: boolean, role: Role = "tester", workspaces: string[] = []): Promise<JoinRequest> {
  const r = await db().get<JoinRequest>("joinreqs", id);
  if (!r || r.status !== "waiting") throw new JoinError("That request has already been dealt with.");
  const t = await getTeam(r.team);
  if (!t || !(await canReview(t, by.id))) throw new JoinError("Only the team’s managers can review requests.");
  if (approve) {
    const into = workspaces.filter((w) => t.workspaces.includes(w));
    if (!into.length) throw new JoinError("Pick at least one product for them.");
    if (role === "tester") await checkTesterRoom(t, 1);
    if (role === "manager") await checkManagerRoom(t, { userId: r.userId });
    for (const ws of into) await addMember(ws, r.userId, role);
    r.role = role;
    r.workspaces = into;
  }
  r.status = approve ? "approved" : "declined";
  r.decidedBy = by.id;
  r.decidedAt = new Date().toISOString();
  await db().put("joinreqs", r.id, r);
  return r;
}
