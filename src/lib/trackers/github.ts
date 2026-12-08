import { createHmac, timingSafeEqual } from "node:crypto";
import type { Ticket } from "../types";
import { IntegrationError, base, call, devBase, type HookEvent, type Remote } from "./common";

// GitHub issues. Closed as completed means fixed; reopened means it came back.
// GitHub has no "in progress", so an assignee on an open issue stands for it.

export type GitHubCfg = { repo: string; token: string; apiBase?: string };

// GITHUB_API_URL is for GitHub Enterprise; set on the server, never by a visitor.
const api = (c: GitHubCfg) => devBase(c.apiBase) || base(process.env.GITHUB_API_URL || "https://api.github.com");
const headers = (c: GitHubCfg) => ({ authorization: `Bearer ${c.token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "dumpling-uat", "content-type": "application/json" });
const num = (ref: string) => ref.replace(/^#/, "");

const read = (issue: { state?: unknown; state_reason?: unknown }): Remote => {
  const closed = issue.state === "closed";
  const why = issue.state_reason === "not_planned" ? "not planned" : null;
  return { state: closed ? (why ? `Closed, ${why}` : "Closed") : "Open", cat: closed ? (why ? "wontdo" : "done") : "todo" };
};

export const github = {
  async test(c: GitHubCfg) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new IntegrationError("Use the form owner/repository.");
    const r = await call(`${api(c)}/repos/${c.repo}`, { headers: headers(c) }, "GitHub", "repository");
    if (r.has_issues === false) throw new IntegrationError("That repository has issues turned off.");
    return `Connected to ${r.full_name ?? c.repo}.`;
  },
  async push(c: GitHubCfg, t: Ticket, md: string) {
    const r = await call(`${api(c)}/repos/${c.repo}/issues`, { method: "POST", headers: headers(c), body: JSON.stringify({ title: `${t.id}: ${t.title}`, body: md, labels: ["uat", `severity-${t.severity}`] }) }, "GitHub", "repository");
    return { url: String(r.html_url), ref: `#${r.number}`, ...read(r) };
  },
  async state(c: GitHubCfg, ref: string): Promise<Remote> {
    return read(await call(`${api(c)}/repos/${c.repo}/issues/${num(ref)}`, { headers: headers(c) }, "GitHub", "issue"));
  },
  async comment(c: GitHubCfg, ref: string, text: string) {
    await call(`${api(c)}/repos/${c.repo}/issues/${num(ref)}/comments`, { method: "POST", headers: headers(c), body: JSON.stringify({ body: text }) }, "GitHub", "issue");
  },
  async reopen(c: GitHubCfg, ref: string) {
    await call(`${api(c)}/repos/${c.repo}/issues/${num(ref)}`, { method: "PATCH", headers: headers(c), body: JSON.stringify({ state: "open" }) }, "GitHub", "issue");
  },
  /** X-Hub-Signature-256 is an HMAC of the raw body with the secret Dumpling showed them. */
  verify(raw: string, h: Headers, secret: string) {
    const sig = h.get("x-hub-signature-256") ?? "";
    return safeEqual(sig, `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  },
  /** Only issue events matter; pings and everything else are acknowledged and ignored. */
  parse(body: Record<string, unknown>, h: Headers, c: GitHubCfg | undefined): HookEvent | null {
    if (h.get("x-github-event") !== "issues") return null;
    const issue = body.issue as { number?: number; state?: string; state_reason?: string; html_url?: string } | undefined;
    const repo = (body.repository as { full_name?: string } | undefined)?.full_name;
    if (!issue?.number || (c && repo && repo.toLowerCase() !== c.repo.toLowerCase())) return null;
    const action = String(body.action ?? "");
    if (!["closed", "reopened", "assigned"].includes(action)) return null;
    const r = read(issue);
    return { refs: [`#${issue.number}`, issue.html_url ?? ""].filter(Boolean), ...r, assigned: action === "assigned" };
  },
};

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
