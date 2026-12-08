import { randomBytes } from "node:crypto";
import { db } from "./docs";
import { open, seal } from "./secrets";
import { azure, type AzureCfg } from "./trackers/azure";
import { IntegrationError, NAMES, TRACKERS, type HookEvent, type Remote } from "./trackers/common";
import { github, type GitHubCfg } from "./trackers/github";
import { jira, type JiraCfg } from "./trackers/jira";
import { linear, type LinearCfg } from "./trackers/linear";
import type { Ticket, Tracker } from "./types";

// Where tickets go, and how word of them comes back. Kept apart from the
// workspace document so tokens never travel with the workspace to a browser.
//   integrations/<ws>  each tracker's settings (tokens sealed), Slack, the webhook secret
//   hooktokens/<token> which workspace a webhook address belongs to

export { IntegrationError, NAMES, TRACKERS };
export type { AzureCfg, GitHubCfg, JiraCfg, LinearCfg, Remote };
export type Target = Tracker;
export type AnyCfg = GitHubCfg | JiraCfg | LinearCfg | AzureCfg;

export type MomentKind = "ticket" | "fixed" | "verified" | "reopened" | "signoff";
export const MOMENTS: MomentKind[] = ["ticket", "fixed", "verified", "reopened", "signoff"];
export type SlackCfg = { url: string; moments: Record<MomentKind, boolean> };

type Stored = {
  github?: GitHubCfg;
  jira?: JiraCfg;
  linear?: LinearCfg;
  azure?: AzureCfg;
  slack?: SlackCfg;
  hooks?: { token: string; secret: string; last?: Partial<Record<Tracker, string>> };
  syncedAt?: string;
};

type Impl = {
  test(c: AnyCfg): Promise<string>;
  push(c: AnyCfg, t: Ticket, md: string): Promise<{ url: string; ref: string; state?: string }>;
  state(c: AnyCfg, ref: string): Promise<Remote>;
  comment(c: AnyCfg, ref: string, text: string): Promise<void>;
  reopen(c: AnyCfg, ref: string): Promise<void>;
  verify(raw: string, h: Headers, secret: string): boolean;
  parse(body: Record<string, unknown>, h: Headers, c: AnyCfg | undefined): HookEvent | null | Promise<HookEvent | null>;
};
export const IMPL = { github, jira, linear, azure } as unknown as Record<Tracker, Impl>;

const get = async (ws: string) => (await db().get<Stored>("integrations", ws)) ?? {};
const opened = async <T extends { token: string }>(c: T | undefined): Promise<T | undefined> => (c ? { ...c, token: await open(c.token) } : undefined);

/** Every tracker's settings, tokens opened. Server only. */
export async function integrations(ws: string): Promise<Partial<Record<Tracker, AnyCfg>>> {
  const s = await get(ws);
  const lin = await opened(s.linear);
  return {
    github: await opened(s.github),
    jira: await opened(s.jira),
    linear: lin ? { ...lin, signingSecret: lin.signingSecret ? await open(lin.signingSecret) : undefined } : undefined,
    azure: await opened(s.azure),
  };
}

/** What a browser may know: that it's connected, and where to. Never a token. */
export async function publicIntegrations(ws: string) {
  const s = await get(ws);
  return {
    github: s.github ? { repo: s.github.repo } : null,
    jira: s.jira ? { baseUrl: s.jira.baseUrl, email: s.jira.email, projectKey: s.jira.projectKey } : null,
    linear: s.linear ? { teamKey: s.linear.teamKey, labels: s.linear.labels ?? "", signed: !!s.linear.signingSecret } : null,
    azure: s.azure ? { org: s.azure.org, project: s.azure.project, workItemType: s.azure.workItemType || "Bug" } : null,
    slack: s.slack ? { moments: s.slack.moments } : null,
    last: s.hooks?.last ?? {},
    syncedAt: s.syncedAt ?? null,
  };
}

/** Where each connected tracker lives, in a word: for buttons and labels. */
export function placeOf(target: Tracker, c: Record<string, unknown> | null | undefined): string | null {
  if (!c) return null;
  if (target === "github") return String(c.repo);
  if (target === "jira") return String(c.projectKey);
  if (target === "linear") return String(c.teamKey);
  return String(c.project);
}

export async function saveIntegration(ws: string, target: Tracker, cfg: AnyCfg) {
  // Encrypt before taking the lock: sealing may read the key from the store,
  // and a second call from inside a transaction waits on itself.
  const token = await seal(cfg.token);
  const signing = target === "linear" && (cfg as LinearCfg).signingSecret ? await seal((cfg as LinearCfg).signingSecret!) : undefined;
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    const keep = target === "linear" && !signing ? s.linear?.signingSecret : signing;
    (s as Record<string, unknown>)[target] = { ...cfg, token, ...(target === "linear" ? { signingSecret: keep } : {}) };
    await t.put("integrations", ws, s);
  });
}

/** Linear's signing secret can be added after the connection, once their webhook exists. */
export async function saveSigningSecret(ws: string, secret: string) {
  const sealed = await seal(secret);
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    if (!s.linear) throw new IntegrationError("Connect Linear first.");
    s.linear.signingSecret = sealed;
    await t.put("integrations", ws, s);
  });
}

export async function removeIntegration(ws: string, target: Tracker | "slack") {
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    delete s[target];
    if (s.hooks?.last && target !== "slack") delete s.hooks.last[target];
    await t.put("integrations", ws, s);
  });
}

/** Check the settings work before saving them. Linear's team key is swapped for its id here. */
export async function testIntegration(target: Tracker, cfg: AnyCfg): Promise<{ message: string; cfg: AnyCfg }> {
  if (target === "linear") {
    const c = cfg as LinearCfg;
    if (!/^[A-Za-z0-9]{1,10}$/.test(c.teamKey)) throw new IntegrationError("Use the team’s key, the letters before an issue number, like ENG.");
    const found = await linear.find(c);
    return { message: found.message, cfg: { ...c, teamKey: c.teamKey.toUpperCase(), teamId: found.teamId } };
  }
  return { message: await IMPL[target].test(cfg), cfg };
}

/** Create the issue; returns where it lives and where it is. */
export async function pushTicket(target: Tracker, cfg: AnyCfg, t: Ticket, md: string) {
  return IMPL[target].push(cfg, t, md);
}

// ---------- webhooks: how trackers tell us an issue moved ----------

/** The workspace's webhook address token and signing secret, made the first time a manager looks. */
export async function hookInfo(ws: string): Promise<{ token: string; secret: string; last: Partial<Record<Tracker, string>> }> {
  const s = await get(ws);
  if (s.hooks) return { token: s.hooks.token, secret: await open(s.hooks.secret), last: s.hooks.last ?? {} };
  const token = randomBytes(18).toString("base64url");
  const secret = randomBytes(24).toString("hex");
  const sealed = await seal(secret);
  const made = await db().tx(async (t) => {
    const cur = (await t.get<Stored>("integrations", ws)) ?? {};
    if (cur.hooks) return null; // someone else made them first
    cur.hooks = { token, secret: sealed, last: {} };
    await t.put("integrations", ws, cur);
    await t.put("hooktokens", token, { ws });
    return true;
  });
  return made ? { token, secret, last: {} } : hookInfo(ws);
}

/** A new secret (and address), for when the old one may have leaked. Each tracker's webhook must be updated. */
export async function rotateHooks(ws: string) {
  const old = (await get(ws)).hooks?.token;
  await db().tx(async (t) => {
    const cur = (await t.get<Stored>("integrations", ws)) ?? {};
    delete cur.hooks;
    await t.put("integrations", ws, cur);
    if (old) await t.del("hooktokens", old);
  });
  return hookInfo(ws);
}

export async function hookWorkspace(token: string): Promise<string | null> {
  if (!token || token.length < 16) return null;
  return (await db().get<{ ws: string }>("hooktokens", token))?.ws ?? null;
}

export async function hookSecret(ws: string, target: Tracker): Promise<string | null> {
  const s = await get(ws);
  if (target === "linear") return s.linear?.signingSecret ? open(s.linear.signingSecret) : null;
  return s.hooks ? open(s.hooks.secret) : null;
}

export async function markEvent(ws: string, target: Tracker) {
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    if (!s.hooks) return;
    s.hooks.last = { ...s.hooks.last, [target]: new Date().toISOString() };
    await t.put("integrations", ws, s);
  });
}

export async function lastSynced(ws: string) {
  return (await get(ws)).syncedAt ?? null;
}

export async function markSynced(ws: string) {
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    s.syncedAt = new Date().toISOString();
    await t.put("integrations", ws, s);
  });
}

// ---------- Slack ----------

export const allMoments = (): Record<MomentKind, boolean> => ({ ticket: true, fixed: true, verified: true, reopened: true, signoff: true });

export function slackUrlOk(url: string) {
  if (/^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/\S+$/.test(url)) return true;
  // A local stand-in for Slack, during development only.
  return process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
}

export async function slackOf(ws: string): Promise<SlackCfg | null> {
  const s = (await get(ws)).slack;
  return s ? { ...s, url: await open(s.url) } : null;
}

export async function saveSlack(ws: string, patch: { url?: string; moments?: Partial<Record<MomentKind, boolean>> }) {
  const url = patch.url ? await seal(patch.url) : undefined;
  await db().tx(async (t) => {
    const s = (await t.get<Stored>("integrations", ws)) ?? {};
    if (!s.slack && !url) throw new IntegrationError("Connect Slack first.");
    const moments = { ...allMoments(), ...s.slack?.moments, ...patch.moments };
    s.slack = { url: url ?? s.slack!.url, moments };
    await t.put("integrations", ws, s);
  });
}

/** Post one plain message. Returns false on any failure; never throws. */
export async function postSlack(url: string, text: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5_000) });
    return r.ok;
  } catch {
    return false;
  }
}
