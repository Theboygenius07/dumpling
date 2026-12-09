import { membersOf, userFrom, usersById } from "@/lib/auth";
import { appUrl } from "@/lib/billing";
import { domainOf, isWorkEmail, nameFromDomain } from "@/lib/domains";
import { JoinError, cancelRequest, myRequest, requestJoin, teamFor } from "@/lib/joins";
import { joinRequestMail } from "@/lib/mail";
import { getTeam, isAdmin, teamsOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/**
 * For someone with no product: is their company already here, have they asked to
 * join it, and do they already run a team of their own (an owner whose last
 * product was deleted makes the next one, and never asks to join their own team)?
 */
export async function GET(req: Request) {
  const user = await userFrom(req);
  if (!user) return Response.json({ message: "Sign in first." }, { status: 401 });
  const work = isWorkEmail(user.email);
  const domain = work ? domainOf(user.email) : null;
  const [found, r, mine] = await Promise.all([teamFor(user), myRequest(user.id), teamsOf(user.id)]);
  const own = mine.find((x) => isAdmin(x, user.id)) ?? null;
  const t = found && !isAdmin(found, user.id) ? found : null;
  const asked = r ? await getTeam(r.team) : null;
  return Response.json({
    work,
    domain,
    suggestedName: domain ? nameFromDomain(domain) : null,
    team: t ? { id: t.id, name: t.name, products: t.workspaces.length } : null,
    request: r && asked && !own ? { id: r.id, team: asked.name, at: r.at } : null,
    own: own ? { id: own.id, name: own.name, products: own.workspaces.length } : null,
  });
}

export async function POST(req: Request) {
  const user = await userFrom(req);
  if (!user) return Response.json({ message: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { action?: "request" | "cancel"; team?: string; note?: string } | null;
  try {
    if (b?.action === "cancel") {
      await cancelRequest(user.id);
      return Response.json({ ok: true });
    }
    if (b?.action === "request") {
      const target = b.team ? await getTeam(b.team) : null;
      if (target && isAdmin(target, user.id)) throw new JoinError(`You already run ${target.name}. Add a product to it instead.`);
      const r = await requestJoin(user, b.team ?? "", b.note ?? "");
      // Tell the people who can say yes: the team's admins and its products' managers.
      const t = (await getTeam(r.team))!;
      const ids = new Set(t.admins);
      for (const ws of t.workspaces) for (const m of await membersOf(ws)) if (m.role === "manager") ids.add(m.userId);
      const url = `${appUrl(req)}/settings/members`;
      await Promise.all((await usersById([...ids])).map((u) => joinRequestMail(u.email, user.name, user.email, t.name, r.note, url)));
      return Response.json({ ok: true, request: { id: r.id, team: t.name, at: r.at } });
    }
    throw new JoinError("Nothing to do.");
  } catch (e) {
    return Response.json({ message: e instanceof JoinError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
