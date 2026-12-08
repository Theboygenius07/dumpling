import type { Ticket, Tracker } from "../types";

// What every tracker module shares: one way to call out, one vocabulary for
// where an issue is, and one rule for what that means for a Dumpling ticket.

export class IntegrationError extends Error {}

export const NAMES: Record<Tracker, string> = { github: "GitHub", jira: "Jira", linear: "Linear", azure: "Azure DevOps" };
export const TRACKERS: Tracker[] = ["github", "jira", "linear", "azure"];

/** Where an issue is, in words every tracker can be read into. */
export type Category = "todo" | "doing" | "done" | "wontdo";
export type Remote = { state: string; cat: Category | null };

/** What a webhook said about one issue: which one, and where it is now. */
export type HookEvent = { refs: string[]; state: string; cat: Category | null; assigned?: boolean };

export const base = (u: string) => u.replace(/\/+$/, "");

/** One call out, with a 15 second limit and errors a manager can act on. */
export async function call(url: string, init: RequestInit, what: string, notFound = "project"): Promise<Record<string, unknown>> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r) throw new IntegrationError(`Couldn’t reach ${what}.`);
  const text = await r.text().catch(() => "");
  let body: Record<string, unknown> = {};
  try { body = text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { body = {}; }
  if (r.status === 401 || r.status === 403) throw new IntegrationError(`${what} refused the token. Check it has access.`);
  if (r.status === 404) throw new IntegrationError(`${what} couldn’t find that ${notFound}.`);
  if (!r.ok) {
    const b = body as { message?: string; errorMessages?: string[]; errors?: { message?: string }[] | Record<string, string> };
    const errs = Array.isArray(b.errors) ? b.errors[0]?.message : b.errors && typeof b.errors === "object" ? Object.values(b.errors)[0] : undefined;
    throw new IntegrationError(`${what} said: ${b.message ?? b.errorMessages?.[0] ?? errs ?? r.status}`);
  }
  return body;
}

/**
 * What a ticket becomes when its issue moves. Done means fixed; moving back
 * out of done (or out of fixed and verified here) means it came back; work
 * starting means in progress. Returns null when nothing should change.
 */
export function nextStatus(current: Ticket["status"], cat: Category | null, assigned = false): Ticket["status"] | null {
  const closed = current === "fixed" || current === "verified";
  if (cat === "done") return closed ? null : "fixed";
  if (cat === "doing") return closed ? "reopened" : current === "in-progress" ? null : "in-progress";
  if (cat === "todo") {
    if (closed) return "reopened";
    if (assigned && current === "open") return "in-progress";
    return null;
  }
  return null;
}

/** A guess from a state's name, for trackers that let teams name their own. */
export function categoryOfName(name: string): Category | null {
  const n = name.toLowerCase();
  if (/remove|cancel|won.?t|duplicate|not planned|reject/.test(n)) return "wontdo";
  if (/done|closed|resolved|complete|fixed|shipped|released/.test(n)) return "done";
  if (/progress|active|doing|commit|review|started|develop/.test(n)) return "doing";
  if (/new|to ?do|open|backlog|proposed|approved|triage|reopen/.test(n)) return "todo";
  return null;
}

/** Test servers stand in for the real APIs during development only; a visitor can never point Dumpling elsewhere in production. */
export const devBase = (b?: string) => (b && process.env.NODE_ENV !== "production" ? base(b) : undefined);
