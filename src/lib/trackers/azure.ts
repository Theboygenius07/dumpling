import type { Ticket } from "../types";
import { IntegrationError, base, call, categoryOfName, devBase, type Category, type HookEvent, type Remote } from "./common";
import { safeEqual } from "./github";

// Azure DevOps Boards, through its REST API and a personal access token. Each
// process names its states (New, Active, Resolved, Closed, To Do, Done...),
// and each state belongs to a category, which is what we read.

export type AzureCfg = { org: string; project: string; token: string; workItemType?: string; apiBase?: string };

const root = (c: AzureCfg) => `${devBase(c.apiBase) || base(process.env.AZURE_DEVOPS_URL || "https://dev.azure.com")}/${encodeURIComponent(c.org)}`;
const proj = (c: AzureCfg) => `${root(c)}/${encodeURIComponent(c.project)}`;
const headers = (c: AzureCfg, patch = false) => ({ authorization: `Basic ${Buffer.from(`:${c.token}`).toString("base64")}`, accept: "application/json", "content-type": patch ? "application/json-patch+json" : "application/json" });
const V = "api-version=7.1";
const CAT: Record<string, Category> = { Proposed: "todo", InProgress: "doing", Resolved: "done", Completed: "done", Removed: "wontdo" };
const id = (ref: string) => ref.replace(/^#/, "");
const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown to the small HTML Azure DevOps shows in a work item. */
function html(md: string) {
  const out: string[] = [];
  let rows: string[][] = [];
  let items: string[] = [];
  const inline = (x: string) =>
    esc(x)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/^_(.*)_$/, "<i>$1</i>")
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  const flush = () => {
    if (rows.length) {
      const [head, ...body] = rows;
      out.push(`<table><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join("")}</tr>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</table>`);
      rows = [];
    }
    if (items.length) {
      out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`);
      items = [];
    }
  };
  for (const l of md.split("\n")) {
    if (/^\|/.test(l)) {
      if (items.length) flush();
      if (!/^\|---/.test(l)) rows.push(l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      continue;
    }
    if (/^- /.test(l)) {
      if (rows.length) flush();
      items.push(l.slice(2));
      continue;
    }
    flush();
    const h = l.match(/^#{2,3} (.*)$/);
    out.push(h ? `<h3>${esc(h[1]!)}</h3>` : `<div>${inline(l)}</div>`);
  }
  flush();
  return out.join("");
}

async function states(c: AzureCfg, type: string): Promise<{ name: string; category: string }[]> {
  const r = await call(`${proj(c)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?${V}`, { headers: headers(c) }, "Azure DevOps", "work item type");
  return (r.value as { name: string; category: string }[] | undefined) ?? [];
}

async function read(c: AzureCfg | undefined, state: string, type: string): Promise<Remote> {
  if (c) {
    const hit = (await states(c, type).catch(() => [])).find((s) => s.name === state);
    if (hit) return { state, cat: CAT[hit.category] ?? null };
  }
  return { state, cat: categoryOfName(state) };
}

export const azure = {
  async test(c: AzureCfg) {
    const r = await call(`${root(c)}/_apis/projects/${encodeURIComponent(c.project)}?${V}`, { headers: headers(c) }, "Azure DevOps");
    const kinds = (await states(c, c.workItemType || "Bug").catch(() => null));
    if (!kinds?.length) throw new IntegrationError(`${r.name ?? c.project} has no “${c.workItemType || "Bug"}” work item type. Try Issue or Task.`);
    return `Connected to ${r.name ?? c.project} in ${c.org}.`;
  },
  async push(c: AzureCfg, t: Ticket, md: string) {
    const type = c.workItemType || "Bug";
    const ops = [
      { op: "add", path: "/fields/System.Title", value: `${t.id}: ${t.title}`.slice(0, 250) },
      { op: "add", path: type === "Bug" ? "/fields/Microsoft.VSTS.TCM.ReproSteps" : "/fields/System.Description", value: html(md) },
      { op: "add", path: "/fields/System.Tags", value: `uat; severity-${t.severity}` },
    ];
    const r = await call(`${proj(c)}/_apis/wit/workitems/$${encodeURIComponent(type)}?${V}`, { method: "POST", headers: headers(c, true), body: JSON.stringify(ops) }, "Azure DevOps");
    const fields = (r.fields ?? {}) as Record<string, string>;
    const url = ((r._links as { html?: { href?: string } } | undefined)?.html?.href) ?? `${proj(c)}/_workitems/edit/${r.id}`;
    return { url, ref: `#${r.id}`, state: fields["System.State"] ?? "New" };
  },
  async state(c: AzureCfg, ref: string): Promise<Remote> {
    const r = await call(`${proj(c)}/_apis/wit/workitems/${id(ref)}?fields=System.State,System.WorkItemType&${V}`, { headers: headers(c) }, "Azure DevOps", "work item");
    const f = (r.fields ?? {}) as Record<string, string>;
    return read(c, f["System.State"] ?? "Unknown", f["System.WorkItemType"] ?? c.workItemType ?? "Bug");
  },
  async comment(c: AzureCfg, ref: string, text: string) {
    await call(`${proj(c)}/_apis/wit/workItems/${id(ref)}/comments?api-version=7.1-preview.4`, { method: "POST", headers: headers(c), body: JSON.stringify({ text: esc(text) }) }, "Azure DevOps", "work item");
  },
  /** Back to the type's first proposed state (New, To Do...). */
  async reopen(c: AzureCfg, ref: string) {
    const r = await call(`${proj(c)}/_apis/wit/workitems/${id(ref)}?fields=System.WorkItemType&${V}`, { headers: headers(c) }, "Azure DevOps", "work item");
    const type = ((r.fields ?? {}) as Record<string, string>)["System.WorkItemType"] ?? c.workItemType ?? "Bug";
    const to = (await states(c, type)).find((s) => s.category === "Proposed") ?? (await states(c, type)).find((s) => s.category === "InProgress");
    if (!to) throw new IntegrationError("That work item type has no state to go back to.");
    await call(`${proj(c)}/_apis/wit/workitems/${id(ref)}?${V}`, { method: "PATCH", headers: headers(c, true), body: JSON.stringify([{ op: "add", path: "/fields/System.State", value: to.name }]) }, "Azure DevOps", "work item");
  },
  /** The URL's token is the key. If they set basic authentication on the service hook, the password must be Dumpling's secret. */
  verify(_raw: string, h: Headers, secret: string) {
    const auth = h.get("authorization");
    if (!auth) return true;
    const m = auth.match(/^Basic\s+(.+)$/i);
    if (!m) return false;
    const pass = Buffer.from(m[1]!, "base64").toString().split(":").slice(1).join(":");
    return safeEqual(pass, secret);
  },
  async parse(body: Record<string, unknown>, _h: Headers, c: AzureCfg | undefined): Promise<HookEvent | null> {
    if (body.eventType !== "workitem.updated") return null;
    const res = body.resource as { workItemId?: number; id?: number; fields?: Record<string, { oldValue?: unknown; newValue?: unknown }>; revision?: { fields?: Record<string, unknown> } } | undefined;
    const wid = res?.workItemId ?? res?.revision?.fields?.["System.Id"];
    if (!res || !wid) return null;
    const moved = res.fields?.["System.State"];
    const assigned = !!res.fields?.["System.AssignedTo"]?.newValue;
    if (!moved && !assigned) return null;
    const state = String(moved?.newValue ?? res.revision?.fields?.["System.State"] ?? "");
    const type = String(res.revision?.fields?.["System.WorkItemType"] ?? c?.workItemType ?? "Bug");
    return { refs: [`#${wid}`], ...(await read(c, state, type)), assigned };
  },
};
