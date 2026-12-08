import { createHmac } from "node:crypto";
import { toJira } from "../ticketText";
import type { Ticket } from "../types";
import { IntegrationError, base, call, type Category, type HookEvent, type Remote } from "./common";
import { safeEqual } from "./github";

// Jira Cloud. Every workflow names its statuses differently, but every status
// sits in one of three categories: new, indeterminate, done. Those are what we read.

export type JiraCfg = { baseUrl: string; email: string; token: string; projectKey: string; issueType?: string };

const headers = (c: JiraCfg) => ({ authorization: `Basic ${Buffer.from(`${c.email}:${c.token}`).toString("base64")}`, accept: "application/json", "content-type": "application/json" });
const CAT: Record<string, Category> = { new: "todo", indeterminate: "doing", done: "done" };
type Status = { name?: string; statusCategory?: { key?: string } };
const read = (st: Status | undefined): Remote => ({ state: st?.name ?? "Unknown", cat: CAT[st?.statusCategory?.key ?? ""] ?? null });

export const jira = {
  async test(c: JiraCfg) {
    const me = await call(`${base(c.baseUrl)}/rest/api/2/myself`, { headers: headers(c) }, "Jira");
    await call(`${base(c.baseUrl)}/rest/api/2/project/${encodeURIComponent(c.projectKey)}`, { headers: headers(c) }, "Jira");
    return `Connected as ${me.displayName ?? c.email} to ${c.projectKey}.`;
  },
  async push(c: JiraCfg, t: Ticket, md: string) {
    const r = await call(`${base(c.baseUrl)}/rest/api/2/issue`, {
      method: "POST",
      headers: headers(c),
      body: JSON.stringify({ fields: { project: { key: c.projectKey }, summary: `${t.id}: ${t.title}`.slice(0, 250), description: toJira(md), issuetype: { name: c.issueType || "Bug" }, labels: ["uat", `severity-${t.severity}`] } }),
    }, "Jira");
    return { url: `${base(c.baseUrl)}/browse/${r.key}`, ref: String(r.key), state: "To Do" };
  },
  async state(c: JiraCfg, ref: string): Promise<Remote> {
    const r = await call(`${base(c.baseUrl)}/rest/api/2/issue/${encodeURIComponent(ref)}?fields=status`, { headers: headers(c) }, "Jira", "issue");
    return read((r.fields as { status?: Status } | undefined)?.status);
  },
  async comment(c: JiraCfg, ref: string, text: string) {
    await call(`${base(c.baseUrl)}/rest/api/2/issue/${encodeURIComponent(ref)}/comment`, { method: "POST", headers: headers(c), body: JSON.stringify({ body: text }) }, "Jira", "issue");
  },
  /** Jira has no "reopen" call: take the workflow's own way back to to-do, by name if it has one. */
  async reopen(c: JiraCfg, ref: string) {
    const r = await call(`${base(c.baseUrl)}/rest/api/2/issue/${encodeURIComponent(ref)}/transitions`, { headers: headers(c) }, "Jira", "issue");
    const list = (r.transitions as { id: string; name: string; to?: Status }[] | undefined) ?? [];
    const pick = list.find((x) => /reopen/i.test(x.name)) ?? list.find((x) => x.to?.statusCategory?.key === "new") ?? list.find((x) => x.to?.statusCategory?.key === "indeterminate");
    if (!pick) throw new IntegrationError("Jira’s workflow has no way back from this status.");
    await call(`${base(c.baseUrl)}/rest/api/2/issue/${encodeURIComponent(ref)}/transitions`, { method: "POST", headers: headers(c), body: JSON.stringify({ transition: { id: pick.id } }) }, "Jira", "issue");
  },
  /** The URL's token is the key. If they also set a secret on the Jira webhook, Jira signs the body and we check it. */
  verify(raw: string, h: Headers, secret: string) {
    const sig = h.get("x-hub-signature") ?? h.get("x-hub-signature-256");
    if (!sig) return true;
    return safeEqual(sig, `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  },
  parse(body: Record<string, unknown>, _h: Headers, c: JiraCfg | undefined): HookEvent | null {
    const ev = String(body.webhookEvent ?? "");
    if (ev !== "jira:issue_updated" && ev !== "jira:issue_created") return null;
    const issue = body.issue as { key?: string; fields?: { status?: Status; project?: { key?: string } } } | undefined;
    if (!issue?.key) return null;
    const project = issue.fields?.project?.key;
    if (c && project && project.toUpperCase() !== c.projectKey.toUpperCase()) return null;
    const moved = ((body.changelog as { items?: { field?: string }[] } | undefined)?.items ?? []).some((i) => i.field === "status");
    const assigned = ((body.changelog as { items?: { field?: string }[] } | undefined)?.items ?? []).some((i) => i.field === "assignee");
    if (!moved && !assigned) return null;
    return { refs: [issue.key], ...read(issue.fields?.status), assigned };
  },
};
