import { access } from "@/lib/access";
import { appUrl } from "@/lib/billing";
import {
  IntegrationError, MOMENTS, TRACKERS, hookInfo, postSlack, publicIntegrations, removeIntegration, rotateHooks, saveIntegration,
  saveSigningSecret, saveSlack, slackOf, slackUrlOk, testIntegration, type AnyCfg, type MomentKind, type Target,
} from "@/lib/integrations";
import { isDemo, read } from "@/lib/store";
import { LimitError, checkIntegrations, effectivePlan, limitResponse, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** What's connected, the webhook addresses to paste into each tracker, and when each last spoke. Managers only. */
export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const [pub, hooks, team] = await Promise.all([publicIntegrations(a.ws), hookInfo(a.ws), teamOf(a.ws)]);
  const base = appUrl(req);
  return Response.json({
    ...pub,
    allowed: isDemo(a.ws) || effectivePlan(team).integrations,
    hooks: {
      secret: hooks.secret,
      urls: Object.fromEntries(TRACKERS.map((t) => [t, `${base}/api/hooks/${t}/${hooks.token}`])),
      last: hooks.last,
    },
  });
}

type Body = {
  action?: "test" | "save" | "remove" | "signing" | "rotate" | "moments";
  target?: Target | "slack";
  // GitHub
  repo?: string;
  // Jira
  baseUrl?: string; email?: string; projectKey?: string; issueType?: string;
  // Linear
  teamKey?: string; labels?: string; signingSecret?: string;
  // Azure DevOps
  org?: string; project?: string; workItemType?: string;
  // all trackers
  token?: string;
  // Slack
  url?: string; moments?: Partial<Record<MomentKind, boolean>>;
  /** Development only: point a tracker at a local stand-in for its API. Ignored in production. */
  apiBase?: string;
};

const localHttp = (u: string) => process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u);

function configFrom(target: Target, b: Body): AnyCfg {
  const token = b.token?.trim() ?? "";
  if (!token) throw new IntegrationError(target === "linear" ? "Paste an API key." : "Paste a token.");
  const dev = process.env.NODE_ENV !== "production" && b.apiBase ? { apiBase: b.apiBase } : {};
  if (target === "github") return { repo: b.repo?.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "") ?? "", token, ...dev };
  if (target === "jira") {
    const baseUrl = b.baseUrl?.trim() ?? "";
    if (!/^https:\/\//.test(baseUrl) && !process.env.DUMPLING_ALLOW_HTTP && !localHttp(baseUrl)) throw new IntegrationError("Use your Jira site’s https:// address.");
    return { baseUrl, email: b.email?.trim() ?? "", token, projectKey: (b.projectKey ?? "").trim().toUpperCase(), issueType: b.issueType?.trim() || undefined };
  }
  if (target === "linear") return { token, teamKey: (b.teamKey ?? "").trim(), teamId: "", labels: b.labels?.trim() || undefined, signingSecret: b.signingSecret?.trim() || undefined, ...dev };
  // Azure DevOps: accept the organisation's address or just its name.
  const org = (b.org ?? "").trim().replace(/^https:\/\/dev\.azure\.com\//, "").replace(/^https:\/\/([\w-]+)\.visualstudio\.com.*$/, "$1").replace(/\/.*$/, "");
  if (!/^[\w.-]+$/.test(org)) throw new IntegrationError("Use your organisation’s name, as in dev.azure.com/your-org.");
  if (!(b.project ?? "").trim()) throw new IntegrationError("Name the project.");
  return { org, project: b.project!.trim(), token, workItemType: b.workItemType?.trim() || undefined, ...dev };
}

/** Connect, test or disconnect a tracker or Slack. A connection is tested before it's saved. */
export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as Body | null;
  const target = b?.target;
  try {
    if (b?.action === "rotate") {
      await rotateHooks(a.ws);
      return Response.json({ ok: true, message: "New webhook address and secret made. Update them in each tracker." });
    }
    if (target !== "slack" && !TRACKERS.includes(target as Target)) return Response.json({ message: "Which tool?" }, { status: 400 });
    if (b?.action === "remove") { await removeIntegration(a.ws, target!); return Response.json({ ok: true }); }
    if (!isDemo(a.ws)) checkIntegrations(await teamOf(a.ws));

    if (target === "slack") {
      if (b?.action === "moments") {
        const moments = Object.fromEntries(Object.entries(b.moments ?? {}).filter(([k, v]) => MOMENTS.includes(k as MomentKind) && typeof v === "boolean"));
        await saveSlack(a.ws, { moments });
        return Response.json({ ok: true });
      }
      const given = b?.url?.trim();
      if (given && !slackUrlOk(given)) throw new IntegrationError("Use the webhook address Slack gave you. It starts https://hooks.slack.com/.");
      const url = given || (await slackOf(a.ws))?.url;
      if (!url) throw new IntegrationError("Paste the webhook address from Slack.");
      const product = (await read(a.ws))?.cycle.product ?? "your product";
      const sent = await postSlack(url, `Dumpling is connected. Tickets, fixes, retests and sign-offs for ${product} will appear here.`);
      if (!sent) throw new IntegrationError("Slack didn’t take the message. Check the address, and that the app is still installed.");
      if (b?.action === "save") await saveSlack(a.ws, { url });
      return Response.json({ ok: true, message: "Sent a message to Slack. Look for it in the channel." });
    }

    if (b?.action === "signing") {
      if (target !== "linear") throw new IntegrationError("Only Linear needs its own signing secret.");
      const secret = b.signingSecret?.trim() ?? "";
      if (secret.length < 8) throw new IntegrationError("Paste the signing secret Linear shows for the webhook.");
      await saveSigningSecret(a.ws, secret);
      return Response.json({ ok: true, message: "Saved. Linear’s updates are checked with it from now on." });
    }

    const { message, cfg } = await testIntegration(target as Target, configFrom(target as Target, b ?? {}));
    if (b?.action === "save") await saveIntegration(a.ws, target as Target, cfg);
    return Response.json({ ok: true, message });
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    return Response.json({ message: e instanceof IntegrationError ? e.message : "That didn’t work. Check the details." }, { status: 400 });
  }
}
