import { access } from "@/lib/access";
import { AuthError, ROLES, addMember, invite, invitesOf, membersOf, removeMember, revokeInvite, usersById, type Role } from "@/lib/auth";
import { appUrl } from "@/lib/billing";
import { inviteMail, mailOn } from "@/lib/mail";
import { isDemo, workspaceRefs } from "@/lib/store";
import { LimitError, checkManagerRoom, checkTesterRoom, limitResponse, teamOf, testersOf } from "@/lib/teams";
import { syncSeatsQuietly } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const members = await membersOf(a.ws);
  const users = await usersById(members.map((m) => m.userId));
  return Response.json({
    members: members.map((m) => ({ ...users.find((u) => u.id === m.userId), role: m.role, you: m.userId === a.user.id })),
    invites: (await invitesOf(a.ws)).map((i) => ({ token: i.token, email: i.email, role: i.role, createdAt: i.createdAt })),
  });
}

type Body = { action?: "invite" | "role" | "remove" | "revoke"; email?: string; role?: Role; userId?: string; token?: string };

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as Body | null;
  try {
    if (b?.role && !ROLES.includes(b.role)) throw new AuthError("That isn’t a role.");
    if (b?.action === "invite") {
      const role = b.role ?? "tester";
      const email = (b.email ?? "").trim().toLowerCase();
      const team = await teamOf(a.ws);
      if (role === "tester" && !isDemo(a.ws)) {
        const { emails } = await testersOf(team);
        if (!emails.has(email)) await checkTesterRoom(team, 1);
      }
      if (role === "manager" && !isDemo(a.ws)) await checkManagerRoom(team, { email });
      const out = await invite(a.ws, email, role);
      if (role === "manager") await syncSeatsQuietly(team);
      const [ws] = await workspaceRefs([a.ws]);
      const url = out.token ? `${appUrl(req)}/signup?invite=${out.token}` : `${appUrl(req)}/signin`;
      const mail = isDemo(a.ws) ? { sent: false } : await inviteMail(email, a.user.name, ws?.name ?? "a product", role, url);
      return Response.json({ ok: true, ...out, emailed: mail.sent, mailOn: mailOn() });
    }
    if (b?.action === "role") {
      if (b.role === "tester" && !isDemo(a.ws)) {
        const already = (await membersOf(a.ws)).find((m) => m.userId === b.userId)?.role === "tester";
        if (!already) await checkTesterRoom(await teamOf(a.ws), 1);
      }
      if (b.userId === a.user.id && b.role !== "manager") throw new AuthError("Ask another manager to change your own role.");
      if (!(await membersOf(a.ws)).some((m) => m.userId === b.userId)) throw new AuthError("They’re not in this workspace.");
      const team = await teamOf(a.ws);
      if (b.role === "manager" && !isDemo(a.ws)) await checkManagerRoom(team, { userId: b.userId });
      await addMember(a.ws, b.userId!, b.role!);
      if (!isDemo(a.ws)) await syncSeatsQuietly(team);
      return Response.json({ ok: true });
    }
    if (b?.action === "remove") {
      if (b.userId === a.user.id) throw new AuthError("You can’t remove yourself. Ask another manager.");
      await removeMember(a.ws, b.userId ?? "");
      if (!isDemo(a.ws)) await syncSeatsQuietly(await teamOf(a.ws));
      return Response.json({ ok: true });
    }
    if (b?.action === "revoke") {
      await revokeInvite(a.ws, b.token ?? "");
      if (!isDemo(a.ws)) await syncSeatsQuietly(await teamOf(a.ws));
      return Response.json({ ok: true });
    }
    throw new AuthError("Nothing to do.");
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    return Response.json({ message: e instanceof AuthError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
