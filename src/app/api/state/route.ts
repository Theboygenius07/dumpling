import { access, viewFor } from "@/lib/access";
import { invitesOf, membersOf, workspacesOf } from "@/lib/auth";
import { canReview, requestsFor } from "@/lib/joins";
import { read, workspaceRefs } from "@/lib/store";
import { DEMO_TEAM, aiAllowance, effectivePlan, getTeam, isAdmin } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** The plan this workspace runs on, as the app's chrome needs it: badge, trial, AI left. */
async function planSummary(ws: string, userId: string) {
  const ai = await aiAllowance(ws);
  const t = await getTeam(ai.teamId);
  if (!t) return { model: false, team: null };
  const p = effectivePlan(t);
  return {
    model: ai.allowed,
    team: {
      id: t.id,
      name: t.name,
      demo: t.id === DEMO_TEAM,
      plan: p.id,
      planName: p.name,
      status: t.status,
      trialEnd: t.trialEnd,
      cancelAtPeriodEnd: t.cancelAtPeriodEnd,
      admin: isAdmin(t, userId),
      ai: { used: ai.used, cap: ai.cap, reason: ai.reason },
      requests: t.id !== DEMO_TEAM && t.joinPolicy === "request" && (await canReview(t, userId)) ? (await requestsFor(t.id)).length : 0,
    },
  };
}

export async function GET(req: Request) {
  const a = await access(req, "view");
  if (a instanceof Response) {
    // Signed in but with no workspace yet: the app sends them to onboarding.
    const body = await a.clone().json().catch(() => ({}));
    if (body.noWorkspace) return Response.json({ empty: true, me: body.me, model: false, team: null, workspaces: [] });
    return a;
  }
  const s = await read(a.ws);
  const workspaces = await workspaceRefs(await workspacesOf(a.user.id));
  const plan = await planSummary(a.ws, a.user.id);
  if (!s) return Response.json({ empty: true, ...plan, workspaces });
  // How far this workspace is through setting up: the app's "Get started" list.
  const [members, invites] = a.role === "manager" ? await Promise.all([membersOf(a.ws), invitesOf(a.ws)]) : [[], []];
  const setup = {
    scripts: s.scripts.length,
    testers: members.filter((m) => m.role === "tester").length + invites.filter((i) => i.role === "tester").length,
    connected: (s.sources ?? []).some((x) => x.count > 0) || s.feedback.some((f) => f.source !== "tester"),
    decided: s.decisions.length,
  };
  return Response.json({ ...viewFor(s, a), ...plan, setup, workspace: a.ws, workspaces });
}
