import { createHmac } from "node:crypto";
import type { Ticket } from "../types";
import { IntegrationError, base, call, devBase, type Category, type HookEvent, type Remote } from "./common";
import { safeEqual } from "./github";

// Linear, through its GraphQL API and a personal API key. Workflow states have
// a type (triage, backlog, unstarted, started, completed, canceled), which is
// what we read, whatever the team calls them.

export type LinearCfg = { token: string; teamKey: string; teamId: string; labels?: string; signingSecret?: string; apiBase?: string };

const api = (c: Pick<LinearCfg, "apiBase">) => `${devBase(c.apiBase) || base(process.env.LINEAR_API_URL || "https://api.linear.app")}/graphql`;
const CAT: Record<string, Category> = { triage: "todo", backlog: "todo", unstarted: "todo", started: "doing", completed: "done", canceled: "wontdo" };
const PRIORITY: Record<Ticket["severity"], number> = { blocker: 1, major: 2, minor: 3, cosmetic: 4 };
type State = { name?: string; type?: string };
const read = (st: State | undefined): Remote => ({ state: st?.name ?? "Unknown", cat: CAT[st?.type ?? ""] ?? null });

async function gql<T>(c: Pick<LinearCfg, "token" | "apiBase">, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const r = await call(api(c), { method: "POST", headers: { authorization: c.token, "content-type": "application/json" }, body: JSON.stringify({ query, variables }) }, "Linear", "team");
  const errs = r.errors as { message?: string }[] | undefined;
  if (errs?.length) throw new IntegrationError(`Linear said: ${errs[0]?.message ?? "an error"}`);
  return r.data as T;
}

export const linear = {
  /** Finds the team by its key (ENG), so nobody has to dig for an id. Returns the id to keep. */
  async find(c: Pick<LinearCfg, "token" | "teamKey" | "apiBase">) {
    const d = await gql<{ viewer: { name: string }; teams: { nodes: { id: string; key: string; name: string }[] } }>(
      c, `query($key: String!) { viewer { name } teams(filter: { key: { eq: $key } }) { nodes { id key name } } }`, { key: c.teamKey.toUpperCase() });
    const team = d.teams.nodes[0];
    if (!team) throw new IntegrationError(`Linear has no team with the key ${c.teamKey.toUpperCase()}.`);
    return { teamId: team.id, message: `Connected as ${d.viewer.name} to ${team.name} (${team.key}).` };
  },
  async test(c: LinearCfg) {
    return (await linear.find(c)).message;
  },
  async push(c: LinearCfg, t: Ticket, md: string) {
    let labelIds: string[] = [];
    const want = (c.labels ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (want.length) {
      const d = await gql<{ team: { labels: { nodes: { id: string; name: string }[] } } }>(c, `query($id: String!) { team(id: $id) { labels { nodes { id name } } } }`, { id: c.teamId });
      labelIds = d.team.labels.nodes.filter((l) => want.includes(l.name.toLowerCase())).map((l) => l.id);
    }
    const d = await gql<{ issueCreate: { success: boolean; issue: { identifier: string; url: string; state: State } } }>(
      c,
      `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url state { name type } } } }`,
      { input: { teamId: c.teamId, title: `${t.id}: ${t.title}`, description: md, priority: PRIORITY[t.severity], ...(labelIds.length ? { labelIds } : {}) } },
    );
    if (!d.issueCreate.success) throw new IntegrationError("Linear didn’t make the issue.");
    return { url: d.issueCreate.issue.url, ref: d.issueCreate.issue.identifier, ...read(d.issueCreate.issue.state) };
  },
  async state(c: LinearCfg, ref: string): Promise<Remote> {
    const d = await gql<{ issue: { state: State } | null }>(c, `query($id: String!) { issue(id: $id) { state { name type } } }`, { id: ref });
    if (!d.issue) throw new IntegrationError("Linear couldn’t find that issue.");
    return read(d.issue.state);
  },
  async comment(c: LinearCfg, ref: string, text: string) {
    const d = await gql<{ issue: { id: string } | null }>(c, `query($id: String!) { issue(id: $id) { id } }`, { id: ref });
    if (!d.issue) throw new IntegrationError("Linear couldn’t find that issue.");
    await gql(c, `mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`, { input: { issueId: d.issue.id, body: text } });
  },
  /** Back to the team's first not-started state. */
  async reopen(c: LinearCfg, ref: string) {
    const d = await gql<{ issue: { id: string; team: { states: { nodes: { id: string; type: string; position: number }[] } } } | null }>(
      c, `query($id: String!) { issue(id: $id) { id team { states { nodes { id type position } } } } }`, { id: ref });
    if (!d.issue) throw new IntegrationError("Linear couldn’t find that issue.");
    const to = d.issue.team.states.nodes.filter((s) => s.type === "unstarted").sort((a, b) => a.position - b.position)[0];
    if (!to) throw new IntegrationError("That Linear team has no to-do state.");
    await gql(c, `mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`, { id: d.issue.id, input: { stateId: to.id } });
  },
  /** Linear-Signature is an HMAC of the raw body with the signing secret Linear shows for the webhook. */
  verify(raw: string, h: Headers, secret: string) {
    const sig = h.get("linear-signature") ?? "";
    return !!secret && safeEqual(sig, createHmac("sha256", secret).update(raw).digest("hex"));
  },
  parse(body: Record<string, unknown>): HookEvent | null {
    if (body.type !== "Issue" || body.action !== "update") return null;
    const ts = Number(body.webhookTimestamp);
    if (ts && Math.abs(Date.now() - ts) > 5 * 60_000) return null; // a replayed old event
    const d = body.data as { identifier?: string; number?: number; team?: { key?: string }; state?: State; assigneeId?: string | null } | undefined;
    const from = (body.updatedFrom ?? {}) as Record<string, unknown>;
    const moved = "stateId" in from;
    const assigned = "assigneeId" in from && !!d?.assigneeId;
    if (!d || (!moved && !assigned)) return null;
    const refs = [d.identifier ?? "", d.team?.key && d.number ? `${d.team.key}-${d.number}` : "", typeof body.url === "string" ? body.url : ""].filter(Boolean);
    return { refs, ...read(d.state), assigned };
  },
};
