import { addMember, roleOf, userFrom, workspacesOf } from "@/lib/auth";
import { LimitError, checkWorkspaceRoom, createTeam, getTeam, isAdmin, limitResponse, linkWorkspace, teamIdOf, teamsOf, type Team } from "@/lib/teams";
import { WS_COOKIE, cookieOf, isDemo } from "@/lib/store";
import { replace, uid, workspaceRefs, wsCookie } from "@/lib/store";
import { ensureSources } from "@/lib/sources";
import { isWorkEmail } from "@/lib/domains";
import { setDomainJoin } from "@/lib/joins";
import { appUrl, syncSeatsQuietly } from "@/lib/billing";
import { welcomeMail } from "@/lib/mail";
import type { Store } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await userFrom(req);
  if (!user) return Response.json({ message: "Sign in first." }, { status: 401 });
  return Response.json({ list: await workspaceRefs(await workspacesOf(user.id)) });
}

type Body = { joinByDomain?: boolean; select?: string; team?: string; teamName?: string; product?: string; productAbout?: string; ticketPrefix?: string; productUrl?: string; name?: string; manager?: string };

/** Switch this browser to a workspace, or create a new one and switch to it. */
export async function POST(req: Request) {
  const user = await userFrom(req);
  if (!user) return Response.json({ message: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b) return Response.json({ message: "Nothing to do." }, { status: 400 });

  if (b.select) {
    if (!(await workspacesOf(user.id)).includes(b.select)) return Response.json({ message: "You’re not a member of that workspace." }, { status: 403 });
    return Response.json({ ok: true, id: b.select }, { headers: { "set-cookie": wsCookie(b.select) } });
  }

  const product = b.product?.trim().slice(0, 40) ?? "";
  if (!product) return Response.json({ message: "Give the product a name." }, { status: 400 });

  // The new workspace joins a team this person looks after: the one asked for, the
  // current workspace's, their first, or a new one named in onboarding.
  let team: Team | null = null;
  if (b.team) {
    const t = await getTeam(b.team);
    if (t && isAdmin(t, user.id)) team = t;
  }
  const current = cookieOf(req, WS_COOKIE);
  if (!team && current && !isDemo(current) && (await roleOf(user.id, current)) === "manager") {
    const t = await getTeam(await teamIdOf(current));
    if (t && isAdmin(t, user.id)) team = t;
  }
  if (!team && !b.teamName) team = (await teamsOf(user.id))[0] ?? null;
  const fresh = !team;
  team ??= await createTeam(b.teamName?.trim() || `${user.name.split(" ")[0]}’s team`, user.id, user.email);
  // A new team made with a company address can be found by teammates at that domain, who ask a manager to let them in.
  if (fresh && b.joinByDomain && isWorkEmail(user.email)) team = await setDomainJoin(team, user, true).catch(() => team!);
  try {
    await checkWorkspaceRoom(team);
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    throw e;
  }
  const prefix = (b.ticketPrefix || product).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) || "T";
  const id = `ws_${product.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 20) || "app"}_${uid("x").slice(2, 7)}`;
  const at = new Date();
  const s: Store = {
    cycle: {
      id: uid("cy"),
      name: b.name?.trim().slice(0, 60) || `${product} · UAT cycle 1`,
      product,
      productAbout: b.productAbout?.trim().slice(0, 120) ?? "",
      ticketPrefix: prefix,
      productUrl: b.productUrl?.trim().slice(0, 200) || "",
      startedAt: at.toISOString(),
      endsAt: new Date(at.getTime() + 14 * 86_400_000).toISOString(),
    },
    testers: [],
    scripts: [],
    feedback: [],
    links: [],
    groups: [],
    tickets: [],
    decisions: [],
    nextTicket: 1,
    manager: `${b.manager?.trim().slice(0, 40) || user.name} (UAT manager)`,
  };
  ensureSources(s);
  await replace(id, s);
  // Whoever makes a workspace manages it.
  await addMember(id, user.id, "manager");
  await linkWorkspace(id, team.id);
  // Its creator manages it, which can take a manager seat if they didn't hold one yet.
  if (!fresh) await syncSeatsQuietly((await getTeam(team.id))!);
  if (fresh && !user.email.endsWith("@demo.dumpling")) await welcomeMail(user.email, user.name, `${appUrl(req)}/`).catch(() => undefined);
  return Response.json({ ok: true, id, team: team.id }, { headers: { "set-cookie": wsCookie(id) } });
}
