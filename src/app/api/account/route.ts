import { AuthError, checkPassword, clearSessionCookie, deleteUser, endAllSessions, membersOf, publicUser, renameUser, setPassword, userFrom, workspacesOf } from "@/lib/auth";
import { db } from "@/lib/docs";
import { isDemo } from "@/lib/store";
import { effectivePlan, saveTeam, teamsOf } from "@/lib/teams";
import { deleteWorkspace } from "@/lib/wsdelete";

export const dynamic = "force-dynamic";

type Body = { name?: string; current?: string; password?: string; everywhere?: boolean; delete?: { confirm: string } };

export async function GET(req: Request) {
  const u = await userFrom(req);
  if (!u) return Response.json({ message: "Sign in first." }, { status: 401 });
  const sessions = (await db().list<{ userId: string }>("sessions")).filter((s) => s.data.userId === u.id).length;
  return Response.json({ user: publicUser(u), sessions, guest: u.email.endsWith("@demo.dumpling") });
}

/** Change your name or password, sign out other devices, or delete the account. */
export async function POST(req: Request) {
  const u = await userFrom(req);
  if (!u) return Response.json({ message: "Sign in first." }, { status: 401 });
  if (u.email.endsWith("@demo.dumpling")) return Response.json({ message: "This is a demo account. Make your own to change it." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Body | null;
  try {
    if (b?.name !== undefined) await renameUser(u.id, b.name);
    if (b?.password !== undefined) {
      if (!(await checkPassword(u, b.current ?? ""))) throw new AuthError("Your current password isn’t right.");
      await setPassword(u.id, b.password);
      await endAllSessions(u.id, req);
    }
    if (b?.everywhere) await endAllSessions(u.id, req);
    if (b?.delete) {
      if (b.delete.confirm.trim().toLowerCase() !== u.email) throw new AuthError("Type your email exactly to confirm.");
      for (const t of await teamsOf(u.id)) {
        const others = t.admins.filter((x) => x !== u.id);
        if (t.ownerId === u.id && !others.length && effectivePlan(t).id !== "free")
          throw new AuthError(`You pay for ${t.name}. Cancel its plan, or make someone else an admin, before deleting your account.`);
        if (t.ownerId === u.id) {
          t.ownerId = others[0] ?? null;
          t.admins = others;
          await saveTeam(t);
        }
      }
      // Products only this person is in would be left where nobody can reach them, so they go too.
      const alone: string[] = [];
      for (const ws of await workspacesOf(u.id)) {
        if (!isDemo(ws) && (await membersOf(ws)).every((m) => m.userId === u.id)) alone.push(ws);
      }
      await deleteUser(u.id);
      for (const ws of alone) await deleteWorkspace(ws);
      return Response.json({ ok: true, deleted: true }, { headers: { "set-cookie": clearSessionCookie } });
    }
    const fresh = await userFrom(req);
    return Response.json({ ok: true, user: fresh ? publicUser(fresh) : null });
  } catch (e) {
    return Response.json({ message: e instanceof AuthError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
