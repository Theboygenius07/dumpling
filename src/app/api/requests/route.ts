import { access } from "@/lib/access";
import { ROLES, usersById, type Role } from "@/lib/auth";
import { appUrl, syncSeatsQuietly } from "@/lib/billing";
import { JoinError, canReview, decide, requestsFor } from "@/lib/joins";
import { joinDecidedMail } from "@/lib/mail";
import { workspaceRefs } from "@/lib/store";
import { DEMO_TEAM, LimitError, limitResponse, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** People at the company's domain who asked to join, waiting for a manager. */
export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const t = await teamOf(a.ws);
  if (t.id === DEMO_TEAM || !(await canReview(t, a.user.id))) return Response.json({ requests: [], products: [], reviewer: false });
  return Response.json({
    requests: (await requestsFor(t.id)).map((r) => ({ id: r.id, name: r.name, email: r.email, note: r.note, at: r.at })),
    products: await workspaceRefs(t.workspaces),
    reviewer: true,
  });
}

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { id?: string; approve?: boolean; role?: Role; workspaces?: string[] } | null;
  try {
    if (!b?.id) throw new JoinError("Nothing to do.");
    if (b.role && !ROLES.includes(b.role)) throw new JoinError("That isn’t a role.");
    const r = await decide(b.id, a.user, !!b.approve, b.role ?? "tester", Array.isArray(b.workspaces) ? b.workspaces : []);
    const t = await teamOf(a.ws);
    if (r.role === "manager") await syncSeatsQuietly(t);
    await joinDecidedMail(r.email, t.name, r.status === "approved", `${appUrl(req)}${r.status === "approved" ? "/welcome" : "/welcome?new=1"}`);
    const [who] = await usersById([r.userId]);
    return Response.json({ ok: true, name: who?.name ?? r.name, status: r.status });
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    return Response.json({ message: e instanceof JoinError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
