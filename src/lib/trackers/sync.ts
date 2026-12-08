import { IMPL, NAMES, integrations, lastSynced, markSynced, type AnyCfg } from "../integrations";
import { change, now, read } from "../store";
import type { Ticket, Tracker } from "../types";
import { nextStatus, type HookEvent, type Remote } from "./common";
import { runLater, setStatus, type Effect } from "./status";

// Two ways word comes back from a tracker: its webhook (instant), and asking
// it (when the tickets page opens, or someone presses Sync now). Both end in
// the same place: `apply`, which moves the ticket and records the remote state.

const GAP = 2 * 60_000; // asking on page load, at most once every 2 minutes
const FORCED_GAP = 10_000; // Sync now, at most once every 10 seconds
const running = new Set<string>();

type Seen = { ticketId: string; target: Tracker; remote: Remote; assigned?: boolean };

/** Record where each issue is, and move tickets whose issue moved. Returns the ids that changed status. */
async function apply(ws: string, seen: Seen[]): Promise<string[]> {
  if (!seen.length) return [];
  const moved: string[] = [];
  let fx: Effect[] = [];
  const s = await change(ws, (st) => {
    for (const x of seen) {
      const t = st.tickets.find((y) => y.id === x.ticketId);
      const p = t?.pushed?.[x.target];
      if (!t || !p) continue;
      // Only a move in the tracker moves the ticket. If a developer marked it
      // fixed here and the issue sits open there, that's not news: leave it be.
      const changed = p.state !== undefined && p.state !== x.remote.state;
      p.state = x.remote.state;
      p.syncedAt = now();
      const to = changed ? nextStatus(t.status, x.remote.cat, x.assigned) : x.assigned && t.status === "open" && x.remote.cat !== "done" ? "in-progress" : null;
      if (!to) continue;
      const out = setStatus(st, t, to, NAMES[x.target], x.target);
      if (out) { fx = fx.concat(out); moved.push(t.id); }
    }
    return st;
  });
  runLater(ws, s, fx);
  return moved;
}

/** Ask each tracker where its issues are. Throttled per workspace; one slow tracker can't hold up the rest for more than 15 seconds a call. */
export async function syncWorkspace(ws: string, force = false): Promise<{ skipped: boolean; at: string | null; checked: number; moved: string[]; errors: string[] }> {
  const at = await lastSynced(ws);
  const since = at ? Date.now() - Date.parse(at) : Infinity;
  if (running.has(ws) || since < (force ? FORCED_GAP : GAP)) return { skipped: true, at, checked: 0, moved: [], errors: [] };
  running.add(ws);
  try {
    await markSynced(ws);
    const s = await read(ws);
    const cfgs = await integrations(ws);
    const jobs: { t: Ticket; target: Tracker; ref: string; cfg: AnyCfg }[] = [];
    for (const t of s?.tickets ?? []) {
      for (const [target, p] of Object.entries(t.pushed ?? {}) as [Tracker, { ref: string }][]) {
        const cfg = cfgs[target];
        if (p && cfg) jobs.push({ t, target, ref: p.ref, cfg });
      }
    }
    // Open work first, then the most recent: if there are many, those matter most.
    const rank = (t: Ticket) => (t.status === "verified" ? 1 : 0);
    jobs.sort((a, b) => rank(a.t) - rank(b.t) || b.t.createdAt.localeCompare(a.t.createdAt));
    const take = jobs.slice(0, 60);
    const seen: Seen[] = [];
    const errors = new Set<string>();
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, take.length) }, async () => {
      while (i < take.length) {
        const j = take[i++]!;
        try {
          seen.push({ ticketId: j.t.id, target: j.target, remote: await IMPL[j.target].state(j.cfg, j.ref) });
        } catch (e) {
          errors.add(`${NAMES[j.target]}: ${(e as Error).message}`);
        }
      }
    }));
    const moved = await apply(ws, seen);
    return { skipped: false, at: now(), checked: seen.length, moved, errors: [...errors].slice(0, 3) };
  } finally {
    running.delete(ws);
  }
}

/** A webhook said an issue moved: find our ticket by the issue's reference and apply it. */
export async function applyHook(ws: string, target: Tracker, ev: HookEvent): Promise<string[]> {
  const s = await read(ws);
  const norm = (x: string) => x.trim().toLowerCase();
  const refs = new Set(ev.refs.map(norm));
  const t = s?.tickets.find((x) => {
    const p = x.pushed?.[target];
    return p && (refs.has(norm(p.ref)) || refs.has(norm(p.url)));
  });
  if (!t) return [];
  return apply(ws, [{ ticketId: t.id, target, remote: { state: ev.state, cat: ev.cat }, assigned: ev.assigned }]);
}
